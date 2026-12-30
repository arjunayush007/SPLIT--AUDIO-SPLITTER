using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Markup;
using Microsoft.Win32;

partial class Split
{
    sealed class Browser
    {
        public string Exe, Name;
        public bool AppMode=true;
        public Browser(string path)
        {
            Exe=path;
            string file=Path.GetFileNameWithoutExtension(path).ToLowerInvariant();
            switch(file) {
                case "brave": Name="Brave"; break;
                case "chrome": Name="Google Chrome"; break;
                case "msedge": Name="Microsoft Edge"; break;
                case "chromium": Name="Chromium"; break;
                case "vivaldi": Name="Vivaldi"; break;
                default:
                    AppMode=false;
                    Name=FileVersionInfo.GetVersionInfo(path).ProductName;
                    if(String.IsNullOrWhiteSpace(Name)) Name=file;
                    break;
            }
        }
        public override string ToString() { return Name; }
    }
    Browser current;
    bool rememberChoice;
    static readonly string preference=Path.Combine(Environment.GetFolderPath(
        Environment.SpecialFolder.LocalApplicationData),"SPLIT","browser.txt");

    static bool ValidBrowserPath(string path)
    {
        return !String.IsNullOrEmpty(path) && path.Length>3 && path[1]==':' && path[2]=='\\'
            && path.EndsWith(".exe",StringComparison.OrdinalIgnoreCase) && File.Exists(path)
            && !String.Equals(path,typeof(Split).Assembly.Location,StringComparison.OrdinalIgnoreCase);
    }
    static void AddBrowser(List<Browser> list,string path)
    {
        if(!ValidBrowserPath(path) || Path.GetFileName(path).Equals("iexplore.exe",StringComparison.OrdinalIgnoreCase)
            || list.Any(b=>String.Equals(b.Exe,path,StringComparison.OrdinalIgnoreCase))) return;
        list.Add(new Browser(path));
    }

    static List<Browser> Installed()
    {
        var list=new List<Browser>();
        foreach(string relative in new[]{@"BraveSoftware\Brave-Browser\Application\brave.exe",
            @"Google\Chrome\Application\chrome.exe",@"Microsoft\Edge\Application\msedge.exe",
            @"Vivaldi\Application\vivaldi.exe",@"Mozilla Firefox\firefox.exe",@"Opera\opera.exe"})
            foreach(var dir in new[]{Environment.SpecialFolder.LocalApplicationData,Environment.SpecialFolder.ProgramFiles,Environment.SpecialFolder.ProgramFilesX86})
                AddBrowser(list,Path.Combine(Environment.GetFolderPath(dir),relative));
        // Extract just the executable. Never run a registration command through the shell.
        foreach(var root in new[]{Registry.CurrentUser,Registry.LocalMachine})
        foreach(var key in new[]{@"Software\Clients\StartMenuInternet",@"Software\WOW6432Node\Clients\StartMenuInternet"}) {
            try {
                using(var clients=root.OpenSubKey(key)) {
                    if(clients==null) continue;
                    foreach(var name in clients.GetSubKeyNames()) {
                        using(var entry=clients.OpenSubKey(name+@"\shell\open\command")) {
                            if(entry==null) continue;
                            string command=Convert.ToString(entry.GetValue("")).Trim();
                            int end=command.IndexOf(".exe",StringComparison.OrdinalIgnoreCase);
                            if(end>=0) AddBrowser(list,command.Substring(0,end+4).Trim('"'));
                        }
                    }
                }
            } catch(UnauthorizedAccessException) { }
        }
        return list;
    }

    static string SavedBrowser()
    {
        try { return File.Exists(preference)?File.ReadAllText(preference).Trim():""; }
        catch(IOException) { return ""; }
        catch(UnauthorizedAccessException) { return ""; }
    }
    void SaveBrowser()
    {
        if(!rememberChoice) return;
        rememberChoice=false;
        try {
            Directory.CreateDirectory(Path.GetDirectoryName(preference));
            File.WriteAllText(preference,current.Exe);
        } catch(Exception e) { MessageBox.Show("Could not save browser preference. "+e.Message,"SPLIT"); }
    }

    bool ChooseBrowser(string option)
    {
        var list=Installed();
        string saved=SavedBrowser();
        if(ValidBrowserPath(saved)) AddBrowser(list,saved);
        current=list.FirstOrDefault(b=>String.Equals(b.Exe,saved,StringComparison.OrdinalIgnoreCase));
        if(option=="--brave") current=list.FirstOrDefault(b=>b.Name=="Brave");
        if(option=="--chrome") current=list.FirstOrDefault(b=>b.Name=="Google Chrome");
        if(option=="" && saved=="") current=list.FirstOrDefault();
        if(option!="--choose" && current!=null) return true;

        Window picker;
        using(var xml=typeof(Split).Assembly.GetManifestResourceStream("Browser.xaml"))
            picker=(Window)XamlReader.Load(xml);
        var combo=(ComboBox)picker.FindName("Choices");
        var path=(TextBlock)picker.FindName("PathLabel");
        var detail=(TextBlock)picker.FindName("Detail");
        var start=(Button)picker.FindName("Launch");
        foreach(var browser in list) combo.Items.Add(browser);
        combo.SelectionChanged+=delegate {
            var selected=combo.SelectedItem as Browser;
            start.IsEnabled=selected!=null;
            if(selected==null) return;
            path.Text=selected.Exe;
            detail.Text=selected.AppMode ? "SPLIT will request a standalone window. Open both source tabs in this browser profile." :
                "This browser will open a regular page. Live splitting requires tab audio sharing and suppression of the original sound.";
        };
        if(combo.Items.Count>0) combo.SelectedItem=current??list[0];
        ((Button)picker.FindName("Browse")).Click+=delegate {
            var dialog=new OpenFileDialog {Title="Select a trusted browser executable",Filter="Browser program (*.exe)|*.exe"};
            if(dialog.ShowDialog(picker)!=true) return;
            if(!ValidBrowserPath(dialog.FileName)) {
                MessageBox.Show(picker,"Select a browser installed on a local drive.","SPLIT"); return;
            }
            var browser=new Browser(dialog.FileName);
            combo.Items.Add(browser);
            combo.SelectedItem=browser;
        };
        start.Click+=delegate {
            current=(Browser)combo.SelectedItem;
            rememberChoice=((CheckBox)picker.FindName("Remember")).IsChecked==true;
            picker.DialogResult=true;
        };
        picker.Activated+=delegate { picker.Topmost=false; };
        return picker.ShowDialog()==true;
    }

    void OpenChooser()
    {
        Process.Start(new ProcessStartInfo(typeof(Split).Assembly.Location,"--choose") {UseShellExecute=false});
    }
}
