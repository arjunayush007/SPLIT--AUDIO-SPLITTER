using System;
using System.IO;
using NAudio.Wave;
using NAudio.Wave.SampleProviders;

// Windows requests blocks of interleaved samples: L0 R0 L1 R1 ...
public sealed class EarPair : ISampleProvider
{
    readonly ISampleProvider left, right;
    float[] a = new float[0], b = new float[0];
    public volatile float LeftGain, RightGain;
    public WaveFormat WaveFormat { get; private set; }

    public EarPair(ISampleProvider l, ISampleProvider r, int rate)
    {
        left = Prepare(l, rate);
        right = Prepare(r, rate);
        WaveFormat = WaveFormat.CreateIeeeFloatWaveFormat(rate, 2);
    }

    static ISampleProvider Prepare(ISampleProvider source, int rate)
    {
        // Average both channels so neither half of a stereo file gets lost.
        if (source.WaveFormat.Channels == 2)
            source = new StereoToMonoSampleProvider(source) { LeftVolume=.5f, RightVolume=.5f };
        if (source.WaveFormat.Channels != 1)
            throw new InvalidDataException("Choose mono or stereo WAV files.");
        if (source.WaveFormat.SampleRate != rate)
            source = new WdlResamplingSampleProvider(source, rate);
        return source;
    }

    public int Read(float[] buffer, int offset, int count)
    {
        int frames = count / 2;
        if (a.Length < frames) { a = new float[frames]; b = new float[frames]; }
        int na = left.Read(a, 0, frames);
        int nb = right.Read(b, 0, frames);
        int length = Math.Max(na, nb);
        // The shorter file leaves silence in its ear until the longer one ends.
        for (int i=0; i<length; i++)
        {
            buffer[offset + 2*i] = i < na ? a[i] * LeftGain : 0;
            buffer[offset + 2*i + 1] = i < nb ? b[i] * RightGain : 0;
        }
        return length * 2;
    }
}
