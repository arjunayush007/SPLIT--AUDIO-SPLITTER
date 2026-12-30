using System;
using System.IO;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using NAudio.Wave;

using System.Windows.Controls;
partial class Split
{
    static WaveFileReader Source(int channels, int rate, params float[] samples)
    {
        var stream=new MemoryStream();
        using(var writer=new WaveFileWriter(stream,WaveFormat.CreateIeeeFloatWaveFormat(rate,channels)))
            writer.WriteSamples(samples,0,samples.Length);
        return new WaveFileReader(new MemoryStream(stream.ToArray()));
    }
    static void CheckSamples(Window window,string path,int devices,int sessions)
    {
        using(var a=Source(2,48000,1,0,-1,0))
        using(var b=Source(1,48000,-1)) {
            var ears=new EarPair(a.ToSampleProvider(),b.ToSampleProvider(),48000) { LeftGain=.5f, RightGain=.25f };
            float[] result=new float[8];
            if(ears.Read(result,1,6)!=4 || result[1]!=.25f || result[2]!=-.25f ||
               result[3]!=-.25f || result[4]!=0 || ears.Read(result,0,8)!=0)
                throw new Exception("Channel test failed");
        }
        using(var a=Source(1,24000,new float[2400]))
        using(var b=Source(1,48000,new float[4800])) {
            var ears=new EarPair(a.ToSampleProvider(),b.ToSampleProvider(),48000);
            float[] samples=new float[512];
            int count=0,n;
            while((n=ears.Read(samples,0,512))>0 && count<20000) count+=n;
            if(Math.Abs(count-9600)>10) throw new Exception("Rate conversion failed "+count);
        }
        var root=(FrameworkElement)window.Content;
        root.Measure(new Size(820,670));
        root.Arrange(new Rect(0,0,820,670));
        root.UpdateLayout();
        var bitmap=new RenderTargetBitmap(820,670,96,96,PixelFormats.Pbgra32);
        bitmap.Render(root);
        var png=new PngBitmapEncoder();
        png.Frames.Add(BitmapFrame.Create(bitmap));
        using(var f=File.Create(path+".png")) png.Save(f);
        File.WriteAllText(path,"PASS. Devices "+devices+", sessions "+sessions);
    }
    void RunTests(string path)
    {
        CheckSamples(window, path, devices.Count, sessions.Count);
        if(devices.Count>0) {
            Find<Slider>("GainL").Value=0;
            Find<Slider>("GainR").Value=0;
            for(int i=0;i<2;i++) {
                Start();
                System.Threading.Thread.Sleep(350);
                if(output==null || output.PlaybackState!=PlaybackState.Playing)
                    throw new Exception("Silent playback failed "+status.Text);
                Finish("Test stopped");
                Scan();
            }
            File.AppendAllText(path," / two silent starts, stops and refreshes passed");
        }
        Release();
    }
}
