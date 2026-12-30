using System;
using System.IO;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Markup;
using System.Reflection;
using System.Collections.Generic;
using System.Diagnostics;
using NAudio.CoreAudioApi;
using NAudio.Wave;
using NAudio.Wave.SampleProviders;

partial class Split
{
    Window window;
    T Find<T>(string name) where T: FrameworkElement { return (T)window.FindName(name); }
    readonly List<MMDevice> devices = new List<MMDevice>();
    readonly List<AudioSessionControl> sessions = new List<AudioSessionControl>();
    ComboBox selector;
    TextBlock status, notice;
    string left, right;
    readonly byte[][] localFiles=new byte[2][];
    bool demoPlaying;
    readonly Stopwatch elapsed=new Stopwatch();
    double length;
    WaveFileReader l, r;
    EarPair pair;
    WasapiOut output;

    [STAThread]
    static int Main(string[] args)
    {
        try {
            var app = new Application();
            var ui = new Split();
            if (args.Length == 2 && args[0]=="--test") {
                ui.RunTests(args[1]);
                return 0;
            }
            if(args.Length==0 || args[0]!="--classic") {
                app.ShutdownMode=ShutdownMode.OnExplicitShutdown;
                if(!ui.ChooseBrowser(args.Length==0?"":args[0])) return 0;
                if(ui.Desktop()) return app.Run();
                app.ShutdownMode=ShutdownMode.OnLastWindowClose;
            }
            return app.Run(ui.window);
        } catch (Exception e) {
            if (args.Length==2 && args[0]=="--test") File.WriteAllText(args[1],e.ToString());
            else MessageBox.Show(e.Message,"SPLIT");
            return 1;
        }
    }

    Split()
    {
        using (var xml = Assembly.GetExecutingAssembly().GetManifestResourceStream("Main.xaml"))
            window = (Window)XamlReader.Load(xml);
        selector=Find<ComboBox>("Devices");
        status=Find<TextBlock>("Status");
        notice=Find<TextBlock>("Notice");
        selector.SelectionChanged += delegate { LoadSessions(); };
        Find<Button>("Refresh").Click += delegate { Scan(); };
        Find<Button>("PickL").Click += delegate { Pick(true); };
        Find<Button>("PickR").Click += delegate { Pick(false); };
        Find<Button>("Play").Click += delegate { Start(); };
        Find<Button>("Stop").Click += delegate { Finish("Stopped."); };
        Find<Slider>("GainL").ValueChanged += delegate { UpdateGain(); };
        Find<Slider>("GainR").ValueChanged += delegate { UpdateGain(); };
        window.Closed += delegate { Finish(""); Release(); };
        string demo=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"demo");
        string a=Path.Combine(demo,"Left.wav"), b=Path.Combine(demo,"Right.wav");
        if(File.Exists(a) && File.Exists(b)) {
            left=a; right=b;
            Find<TextBlock>("FileL").Text="Left.wav   /   Demo voice";
            Find<TextBlock>("FileR").Text="Right.wav   /   Demo voice";
            status.Text="Demo ready. Start at a low volume.";
        }
        Find<Button>("Browser").Click += delegate { OpenChooser(); };
        Scan();
    }

    void Release()
    {
        selector.Items.Clear();
        foreach (var d in devices) d.Dispose();
        devices.Clear();
    }

    void Scan()
    {
        int index=selector.SelectedIndex;
        string keep = index<0 ? null : devices[index].ID;
        Release();
        try {
            using (var api=new MMDeviceEnumerator()) {
                string primary=null;
                if (api.HasDefaultAudioEndpoint(DataFlow.Render,Role.Multimedia))
                    using (var d=api.GetDefaultAudioEndpoint(DataFlow.Render,Role.Multimedia)) primary=d.ID;
                int chosen=0;
                foreach (var d in api.EnumerateAudioEndPoints(DataFlow.Render,DeviceState.Active)) {
                    if (d.ID==(keep??primary)) chosen=devices.Count;
                    selector.Items.Add(d.FriendlyName + (d.ID==primary ? "  (default)" : ""));
                    devices.Add(d);
                }
                if (devices.Count>0) selector.SelectedIndex=chosen;
                else notice.Text="Connect a playback device and refresh.";
            }
        } catch(Exception e) { notice.Text=e.Message; }
        Buttons();
    }

    void LoadSessions()
    {
        var rows=Find<StackPanel>("Rows");
        rows.Children.Clear();
        foreach(var s in sessions) s.Dispose();
        sessions.Clear();
        notice.Text="";
        if (selector.SelectedIndex<0) return;
        try {
            var list=devices[selector.SelectedIndex].AudioSessionManager.Sessions;
            for(int i=0; i<list.Count; i++) {
                var s=list[i];
                sessions.Add(s);
                try { AddRow(rows,s); }
                catch(Exception) { notice.Text="A session was unavailable. Refresh to retry."; }
            }
            if(rows.Children.Count==0 && notice.Text=="") notice.Text="Play audio in an app, then refresh.";
        } catch(Exception e) { notice.Text=e.Message; }
    }

    void AddRow(StackPanel rows, AudioSessionControl s)
    {
        string name="System sounds";
        if(!s.IsSystemSoundsSession) {
            int pid=(int)s.GetProcessID;
            name="Process "+pid;
            try { using(var p=Process.GetProcessById(pid)) name=p.ProcessName; }
            catch(ArgumentException) { return; }
        }
        if(String.Equals(name,"audiodg",StringComparison.OrdinalIgnoreCase))
            name="Windows audio engine (audiodg)";
        var volume=s.SimpleAudioVolume;
        var row=new DockPanel { Margin=new Thickness(0,7,0,7) };
        var label=new TextBlock { Text=name, Width=164, TextTrimming=TextTrimming.CharacterEllipsis, VerticalAlignment=VerticalAlignment.Center };
        var level=new TextBlock { Width=60, TextAlignment=TextAlignment.Center, VerticalAlignment=VerticalAlignment.Center };
        var slider=new Slider { Maximum=100, Value=volume.Volume*100, VerticalAlignment=VerticalAlignment.Center };
        System.Windows.Automation.AutomationProperties.SetName(slider,name+" volume");
        var mute=new Button { Content=volume.Mute?"Unmute":"Mute", Width=88, Padding=new Thickness(6) };
        level.Text=Math.Round(slider.Value)+"%";
        // Attach handlers only after initialization. Scanning never changes volume.
        slider.ValueChanged += delegate {
            try { volume.Volume=(float)(slider.Value/100); level.Text=Math.Round(slider.Value)+"%"; }
            catch(Exception) { notice.Text="Could not set volume. Refresh and try again."; }
        };
        mute.Click += delegate {
            try { volume.Mute=!volume.Mute; mute.Content=volume.Mute?"Unmute":"Mute"; }
            catch(Exception) { notice.Text="Could not change mute. Refresh and try again."; }
        };
        DockPanel.SetDock(mute,Dock.Right);
        DockPanel.SetDock(level,Dock.Right);
        row.Children.Add(label); row.Children.Add(mute); row.Children.Add(level); row.Children.Add(slider);
        rows.Children.Add(row);
    }

    void Pick(bool isLeft)
    {
        var dialog=new Microsoft.Win32.OpenFileDialog { Filter="WAV audio|*.wav" };
        if((window.IsVisible ? dialog.ShowDialog(window) : dialog.ShowDialog())!=true) return;
        if(isLeft) left=dialog.FileName; else right=dialog.FileName;
        var label=Find<TextBlock>(isLeft?"FileL":"FileR");
        label.Text=Path.GetFileName(dialog.FileName);
        label.ToolTip=dialog.FileName;
        status.Text=left!=null && right!=null ? "Ready to play." : "Choose the other file.";
        Buttons();
    }

    void Buttons()
    {
        bool idle=output==null;
        selector.IsEnabled=idle;
        foreach(string key in new[]{"PickL","PickR","Refresh"}) Find<Button>(key).IsEnabled=idle;
        Find<Button>("Play").IsEnabled=idle && left!=null && right!=null && selector.SelectedIndex>=0;
        Find<Button>("Stop").IsEnabled=!idle;
    }

    void UpdateGain()
    {
        if(levelA!=null) levelA.Volume=(float)(Find<Slider>("GainL").Value/100);
        if(levelB!=null) levelB.Volume=(float)(Find<Slider>("GainR").Value/100);
        if(pair==null) return;
        pair.LeftGain=(float)(Find<Slider>("GainL").Value/100);
        pair.RightGain=(float)(Find<Slider>("GainR").Value/100);
    }

    WaveFileReader Reader(int ear, bool demo)
    {
        if(demo) return new WaveFileReader(Path.Combine(home,"demo",ear==0?"Left.wav":"Right.wav"));
        if(localFiles[ear]!=null) return new WaveFileReader(new MemoryStream(localFiles[ear],false));
        return new WaveFileReader(ear==0?left:right);
    }

    void Start(bool demo=false)
    {
        try {
            var device=devices[selector.SelectedIndex];
            l=Reader(0,demo);
            r=Reader(1,demo);
            length=Math.Max(l.TotalTime.TotalSeconds,r.TotalTime.TotalSeconds);
            using(var client=device.AudioClient) {
                var format=client.MixFormat;
                if(format.Channels<2) throw new InvalidOperationException("Choose a stereo output.");
                pair=new EarPair(l.ToSampleProvider(),r.ToSampleProvider(),format.SampleRate);
            }
            UpdateGain();
            var player=new WasapiOut(device,AudioClientShareMode.Shared,true,100);
            output=player;
            player.Init(new SampleToWaveProvider(pair));
            player.PlaybackStopped += (sender,e) => window.Dispatcher.BeginInvoke(new Action(delegate {
                if(output==player) Finish(e.Exception==null?"Finished.":e.Exception.Message);
            }));
            player.Play();
            elapsed.Restart();
            demoPlaying=demo;
            status.Text=demo?"Playing demo voices":"Playing both files";
            Buttons();
        } catch(Exception e) { Finish("Playback failed. "+e.Message); }
    }

    void Finish(string message)
    {
        elapsed.Reset();
        demoPlaying=false;
        var old=output;
        output=null;
        if(old!=null) old.Dispose();
        if(second!=null) second.Dispose();
        second=null;
        levelA=levelB=null;
        if(deviceA!=null) deviceA.Dispose();
        if(deviceB!=null) deviceB.Dispose();
        deviceA=deviceB=null;
        if(l!=null) l.Dispose();
        if(r!=null) r.Dispose();
        l=r=null;
        pair=null;
        status.Text=message;
        Buttons();
    }
}
