using NAudio.Wave;
using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Threading;

partial class Split
{
    readonly HttpListener local = new HttpListener();
    readonly string ticket = Guid.NewGuid().ToString("N");
    readonly DispatcherTimer lifetime = new DispatcherTimer();
    string origin;
    int viewers;
    bool stopping;
    readonly string home = AppDomain.CurrentDomain.BaseDirectory;

    bool Desktop()
    {
        try {
            var random=new Random();
            for(int i=0;i<12;i++) {
                origin="http://127.0.0.1:"+random.Next(49152,65535);
                local.Prefixes.Clear();
                local.Prefixes.Add(origin+"/");
                try { local.Start(); break; } catch(HttpListenerException) { }
            }
            if(!local.IsListening) return false;
            lifetime.Tick += delegate {
                lifetime.Stop();
                if(viewers==0) {
                    stopping=true;
                    local.Close();
                    Finish(""); Release();
                    Application.Current.Shutdown();
                }
            };
            lifetime.Interval=TimeSpan.FromSeconds(60);
            lifetime.Start();
            string url=origin+"/#"+ticket;
            Process.Start(new ProcessStartInfo(current.Exe,current.AppMode?"--app="+url+" --window-size=940,880":url)
                         { UseShellExecute=false });
            window.Dispatcher.BeginInvoke(new Action(Listen));
            return true;
        } catch(Exception e) {
            lifetime.Stop();
            local.Close();
            MessageBox.Show(e.Message,"Opening the classic mixer");
            return false;
        }
    }

    async void Listen()
    {
        while(!stopping) {
            try { Serve(await local.GetContextAsync()); }
            catch(ObjectDisposedException) { return; }
            catch(HttpListenerException) { return; }
        }
    }

    // WAV files and two-device audio stay on this PC.
    async void Serve(HttpListenerContext request)
    {
        var req=request.Request;
        var res=request.Response;
        bool watching=false;
        try {
            res.Headers["Cache-Control"]="no-store";
            res.Headers["X-Frame-Options"]="DENY";
            res.Headers["X-Content-Type-Options"]="nosniff";
            res.Headers["Referrer-Policy"]="no-referrer";
            if(req.Headers["Host"]!=new Uri(origin).Authority) { res.StatusCode=403; return; }
            string path=req.Url.AbsolutePath;
            if(path=="/speaker" && req.IsWebSocketRequest && req.Headers["Origin"]==origin) {
                await StreamTab(request);
                return;
            }
            byte[] bytes;
            if(req.HttpMethod=="GET" && (path=="/" || path=="/tabs.js" || path=="/desktop.js" || path=="/stereo.js")) {
                res.ContentType=path=="/"?"text/html; charset=utf-8":"text/javascript; charset=utf-8";
                bytes=File.ReadAllBytes(Path.Combine(home,path=="/"?"Desktop.html":path.Substring(1)));
            } else {
                if(req.HttpMethod!="POST" || req.Headers["Origin"]!=origin || req.Headers["X-Split"]!=ticket) {
                    res.StatusCode=403; return;
                }
                if(path=="/watch") {
                    // Streaming heartbeats work even when Chrome throttles minimized windows.
                    SaveBrowser();
                    watching=true; viewers++; lifetime.Stop();
                    res.SendChunked=true;
                    res.ContentType="text/plain";
                    byte[] tick=Encoding.ASCII.GetBytes("alive\n");
                    while(!stopping) {
                        await res.OutputStream.WriteAsync(tick,0,tick.Length);
                        await Task.Delay(2500);
                    }
                    return;
                }
                if(path=="/outputs") {
                    res.ContentType="application/json";
                    var list=Encoding.UTF8.GetBytes(new JavaScriptSerializer().Serialize(AvailableOutputs()));
                    res.ContentLength64=list.Length;
                    await res.OutputStream.WriteAsync(list,0,list.Length);
                    return;
                }
                if(path!="/control" && path!="/wav") { res.StatusCode=404; return; }
                res.ContentType="application/json";
                var json=new JavaScriptSerializer();
                if(path=="/wav") {
                    await ReadSelection(req);
                    bytes=Encoding.UTF8.GetBytes(json.Serialize(ControlRequest(
                        new System.Collections.Specialized.NameValueCollection {{"op","state"}})));
                } else bytes=Encoding.UTF8.GetBytes(json.Serialize(ControlRequest(req.QueryString)));
            }
            res.ContentLength64=bytes.Length;
            await res.OutputStream.WriteAsync(bytes,0,bytes.Length);
        } catch(Exception) {
            try { res.StatusCode=400; } catch(Exception) { }
        } finally {
            try { res.Close(); } catch(Exception) { }
            if(watching && --viewers==0 && !stopping) {
                lifetime.Interval=TimeSpan.FromSeconds(6);
                lifetime.Start();
            }
        }
    }

    async Task ReadSelection(HttpListenerRequest req)
    {
        if(output!=null) return;
        int index=req.QueryString["ear"]=="left"?0:1;
        string name=Path.GetFileName(req.QueryString["name"]??"");
        if(!name.EndsWith(".wav",StringComparison.OrdinalIgnoreCase) ||
           req.ContentLength64<44 || req.ContentLength64>256L*1024*1024) {
            status.Text="Choose a valid WAV up to 256 MB.";
            return;
        }
        try {
            byte[] bytes=new byte[(int)req.ContentLength64];
            for(int offset=0;offset<bytes.Length;) {
                int read=await req.InputStream.ReadAsync(bytes,offset,Math.Min(65536,bytes.Length-offset));
                if(read==0) throw new EndOfStreamException();
                offset+=read;
            }
            using(var wave=new WaveFileReader(new MemoryStream(bytes,false))) {
                if(wave.WaveFormat.Channels>2 || wave.Length<=0 || wave.WaveFormat.SampleRate<=0)
                    throw new InvalidDataException();
                var probe=new float[64];
                if(wave.ToSampleProvider().Read(probe,0,64)==0) throw new InvalidDataException();
            }
            if(output!=null) return;
            localFiles[index]=bytes;
            if(index==0) left=name; else right=name;
            status.Text="Ready. Play both files together or try the demo voices.";
        } catch(Exception) { status.Text="Could not read this WAV. Use mono or stereo PCM or float audio. Your selection is unchanged."; }
    }

    object ControlRequest(System.Collections.Specialized.NameValueCollection q)
    {
        string op=q["op"];
        int index,value;
        Int32.TryParse(q["i"],out index);
        Int32.TryParse(q["v"],out value);
        value=Math.Min(100,Math.Max(0,value));
        var rows=Find<StackPanel>("Rows");
        switch(op) {
            case "choose": OpenChooser(); break;
            case "refresh": if(output==null) Scan(); break;
            case "device": if(output==null && index>=0 && index<devices.Count) selector.SelectedIndex=index; break;
            case "volume":
            case "mute":
                var row=(DockPanel)rows.Children[index];
                if(op=="volume") ((Slider)row.Children[3]).Value=value;
                else ((Button)row.Children[1]).RaiseEvent(new RoutedEventArgs(Button.ClickEvent));
                break;
            case "gain": Find<Slider>(index==0?"GainL":"GainR").Value=value; break;
            case "pairplay":
            case "pairdemo":
                if(output==null) PlayTwoFiles(q["a"],q["b"],op=="pairdemo");
                break;
            case "demo": if(output==null && selector.SelectedIndex>=0) Start(true); break;
            case "play": if(output==null && selector.SelectedIndex>=0 && left!=null && right!=null) Start(); break;
            case "stop": Finish("Stopped."); break;
            case "state": break;
            default: throw new InvalidOperationException();
        }
        var apps=new System.Collections.Generic.List<object>();
        foreach(DockPanel row in rows.Children)
            apps.Add(new {name=((TextBlock)row.Children[0]).Text,
                          level=Math.Round(((Slider)row.Children[3]).Value),
                          mute=((Button)row.Children[1]).Content.ToString()});
        var names=new System.Collections.Generic.List<string>();
        foreach(object item in selector.Items) names.Add(item.ToString());
        return new { browser=current.Name, apps, devices=names, device=selector.SelectedIndex, notice=notice.Text,
                     files=new[]{Path.GetFileName(left),Path.GetFileName(right)},
                     gains=new[]{Find<Slider>("GainL").Value,Find<Slider>("GainR").Value},
                     seconds=elapsed.Elapsed.TotalSeconds, length, demoPlaying,
                     playing=output!=null, message=selector.SelectedIndex<0?"Connect an output and click Refresh.":status.Text };
    }
}
