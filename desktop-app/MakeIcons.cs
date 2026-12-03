// Makes the HomeOps desktop icons from the app icon (assets/img/icon-512.png), with Windows'
// built-in drawing library (no downloads):
//   desktop-app/app.ico   the HomeOps icon (exe, desktop shortcut, tray)
//   desktop-app/stop.ico  the same with a red stop badge (Stop HomeOps shortcut)
// Built and run by scripts/build-desktop-app.ps1.
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;

static class MakeIcons
{
    static readonly Color Rose = Color.FromArgb(0xE1, 0x1D, 0x48); // the app's rose-600 (Delete, Discard)

    static Bitmap Draw(Image source, int size, bool stop)
    {
        var bmp = new Bitmap(size, size, PixelFormat.Format32bppArgb);
        using (var g = Graphics.FromImage(bmp))
        {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.InterpolationMode = InterpolationMode.HighQualityBicubic;
            g.PixelOffsetMode = PixelOffsetMode.HighQuality;
            g.Clear(Color.Transparent);
            g.DrawImage(source, new Rectangle(0, 0, size, size));
            if (stop)
            {
                // Red circle with a white square, bottom-right.
                float c = size * 0.52f;
                var badge = new RectangleF(size - c - size * 0.01f, size - c - size * 0.01f, c, c);
                using (var red = new SolidBrush(Rose)) g.FillEllipse(red, badge);
                using (var ring = new Pen(Color.White, Math.Max(1f, size * 0.05f))) g.DrawEllipse(ring, badge);
                float s = c * 0.36f;
                using (var white = new SolidBrush(Color.White))
                    g.FillRectangle(white, badge.X + (c - s) / 2, badge.Y + (c - s) / 2, s, s);
            }
        }
        return bmp;
    }

    // An .ico file holding PNG images (supported since Windows Vista).
    static void WriteIco(Image source, string file, bool stop)
    {
        int[] sizes = { 16, 20, 24, 32, 40, 48, 64, 128, 256 };
        var pngs = new List<byte[]>();
        foreach (int s in sizes)
            using (var bmp = Draw(source, s, stop))
            using (var ms = new MemoryStream()) { bmp.Save(ms, ImageFormat.Png); pngs.Add(ms.ToArray()); }
        using (var fs = new FileStream(file, FileMode.Create))
        using (var w = new BinaryWriter(fs))
        {
            w.Write((short)0); w.Write((short)1); w.Write((short)sizes.Length);
            int offset = 6 + 16 * sizes.Length;
            for (int i = 0; i < sizes.Length; i++)
            {
                w.Write((byte)(sizes[i] >= 256 ? 0 : sizes[i]));
                w.Write((byte)(sizes[i] >= 256 ? 0 : sizes[i]));
                w.Write((byte)0); w.Write((byte)0);
                w.Write((short)1); w.Write((short)32);
                w.Write(pngs[i].Length); w.Write(offset);
                offset += pngs[i].Length;
            }
            foreach (var p in pngs) w.Write(p);
        }
    }

    static int Main(string[] args)
    {
        string root = args.Length > 0 ? args[0] : Path.GetFullPath(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, ".."));
        string app = Path.Combine(root, "desktop-app");
        using (var source = Image.FromFile(Path.Combine(root, "assets", "img", "icon-512.png")))
        {
            WriteIco(source, Path.Combine(app, "app.ico"), false);
            WriteIco(source, Path.Combine(app, "stop.ico"), true);
        }
        Console.WriteLine("Icons written.");
        return 0;
    }
}
