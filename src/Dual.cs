using System;
using System.IO;
using System.Net;
using System.Net.WebSockets;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Collections.Generic;
using System.Web.Script.Serialization;
using System.Windows.Controls;
using NAudio.CoreAudioApi;
using NAudio.Wave;
using NAudio.Wave.SampleProviders;

partial class Split
{
    // Use stable Windows endpoint IDs, never list positions. A reconnect may
    // reorder the list, and changing the default must not redirect a listener.
    static object AvailableOutputs()
    {
        var result=new List<object>();
        using(var api=new MMDeviceEnumerator())
            foreach(var d in api.EnumerateAudioEndPoints(DataFlow.Render,DeviceState.Active))
                using(d) result.Add(new {id=d.ID,name=d.FriendlyName});
        return result;
    }

    static MMDevice OpenEndpoint(string id)
    {
        if(String.IsNullOrEmpty(id)) throw new InvalidOperationException("Select an output.");
        using(var api=new MMDeviceEnumerator())
            foreach(var d in api.EnumerateAudioEndPoints(DataFlow.Render,DeviceState.Active)) {
                if(d.ID==id) return d;
                d.Dispose();
            }
        throw new InvalidOperationException("Output disconnected. Refresh outputs.");
    }

    static WasapiOut StereoPlayer(MMDevice device)
    {
        using(var client=device.AudioClient)
            if(client.MixFormat.Channels<2)
                throw new InvalidOperationException("Select a stereo output instead of a hands-free device.");
        return new WasapiOut(device,AudioClientShareMode.Shared,true,60);
    }

    readonly HashSet<string> liveOutputs=new HashSet<string>();
    class RouteRequest { public string ticket {get;set;} public string id {get;set;} public int rate {get;set;} }

    // A socket carries one stereo stream. Its first packet authorizes and
    // identifies the endpoint. Playback never falls back to default speakers.
    async Task StreamTab(HttpListenerContext request)
    {
        var connection=await request.AcceptWebSocketAsync(null);
        using(var ws=connection.WebSocket)
        using(var cancel=new CancellationTokenSource(5000)) {
            var packet=new byte[16384];
            string reserved=null;
            try {
                var chunk=await ws.ReceiveAsync(new ArraySegment<byte>(packet),cancel.Token);
                if(!chunk.EndOfMessage || chunk.MessageType!=WebSocketMessageType.Text) return;
                var setup=new JavaScriptSerializer().Deserialize<RouteRequest>(Encoding.UTF8.GetString(packet,0,chunk.Count));
                if(setup==null || setup.ticket!=ticket || setup.rate<8000 || setup.rate>192000) return;
                lock(liveOutputs) {
                    if(!liveOutputs.Add(setup.id)) throw new InvalidOperationException("Output already in use.");
                    reserved=setup.id;
                }
                using(var device=OpenEndpoint(setup.id))
                using(var player=StereoPlayer(device)) {
                    var format=new WaveFormat(setup.rate,16,2);
                    var audio=new BufferedWaveProvider(format) { BufferDuration=TimeSpan.FromMilliseconds(450), ReadFully=true };
                    player.Init(audio);
                    player.PlaybackStopped+=(sender,e)=>{try {cancel.Cancel();}catch(ObjectDisposedException){}};
                    await ws.SendAsync(new ArraySegment<byte>(Encoding.ASCII.GetBytes("ready")),WebSocketMessageType.Text,true,cancel.Token);
                    bool started=false;
                    int count=0;
                    while(!stopping) {
                        cancel.CancelAfter(15000);
                        chunk=await ws.ReceiveAsync(new ArraySegment<byte>(packet,count,packet.Length-count),cancel.Token).ConfigureAwait(false);
                        if(chunk.MessageType==WebSocketMessageType.Close) {
                            await ws.CloseOutputAsync(WebSocketCloseStatus.NormalClosure,"Released",CancellationToken.None);
                            break;
                        }
                        if(chunk.MessageType!=WebSocketMessageType.Binary) break;
                        count+=chunk.Count;
                        if(!chunk.EndOfMessage) { if(count==packet.Length) break; continue; }
                        if(count==0 || count%4!=0) break;
                        // Discard stale sound after a stall rather than replaying it late.
                        if(audio.BufferedDuration.TotalMilliseconds>180) audio.ClearBuffer();
                        audio.AddSamples(packet,0,count);
                        count=0;
                        if(!started && audio.BufferedDuration.TotalMilliseconds>=45) {
                            player.Play();
                            started=true;
                        }
                    }
                }
            } catch(Exception) { ws.Abort(); } finally {
                if(reserved!=null) lock(liveOutputs) liveOutputs.Remove(reserved);
            }
        }
    }

    // Files already live in the native process. Keep each source stereo and
    // let its own WASAPI player handle the output device's sample rate.
    WasapiOut second;
    MMDevice deviceA,deviceB;
    VolumeSampleProvider levelA,levelB;
    void PlayTwoFiles(string a,string b,bool demo)
    {
        try {
            if(String.Equals(a,b,StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException("Choose two different outputs.");
            deviceA=OpenEndpoint(a); deviceB=OpenEndpoint(b);
            l=Reader(0,demo); r=Reader(1,demo);
            length=Math.Max(l.TotalTime.TotalSeconds,r.TotalTime.TotalSeconds);
            levelA=new VolumeSampleProvider(l.ToSampleProvider());
            levelB=new VolumeSampleProvider(r.ToSampleProvider());
            UpdateGain();
            var first=output=StereoPlayer(deviceA);
            var other=second=StereoPlayer(deviceB);
            first.Init(new SampleToWaveProvider(levelA));
            other.Init(new SampleToWaveProvider(levelB));
            int finished=0;
            EventHandler<StoppedEventArgs> ended=(sender,e)=>window.Dispatcher.BeginInvoke(new Action(delegate {
                if(output!=first) return;
                if(e.Exception!=null) Finish("Output stopped. Check both devices and refresh.");
                else if(++finished==2) Finish("Finished.");
            }));
            first.PlaybackStopped+=ended; other.PlaybackStopped+=ended;
            first.Play(); other.Play();
            elapsed.Restart();
            demoPlaying=demo;
            status.Text=demo?"Left voice on A · Right voice on B":"Playing on two devices";
            Buttons();
        } catch(Exception e) { Finish("Playback failed. "+e.Message); }
    }
}
