using System;
using System.Globalization;
using System.Windows;
using System.Windows.Media;
using System.Windows.Threading;

namespace PenguinWall
{
    /// <summary>
    /// The single audio player. WPF's MediaPlayer draws nothing and needs no visual tree, which is
    /// exactly what a clock source needs: one instance, one Position, no per-monitor copies.
    /// The wallpaper WebView2 runs with --mute-audio, so sound can only come from here.
    /// </summary>
    internal sealed class MusicEngine : IDisposable
    {
        private readonly MediaPlayer _player = new MediaPlayer();
        private readonly DispatcherTimer _timer;
        private readonly bool _pauseOnLock;

        private string _target;          // what the user (or the panel) asked for - what logs show
        private string _address;         // what MediaPlayer was actually given (may be loopback)
        private string _pending;         // a remote target waiting for the sidecar's proxy
        private DateTime _pendingAt;
        private bool _fallbackTried;
        private bool _opened;
        private bool _userPaused;
        private bool _policyPaused;
        private int _ticks;
        private double _volume = 0.8;

        public MusicEngine(Dispatcher dispatcher, Settings config)
        {
            _pauseOnLock = config.GetBool("music_pause_on_lock", true);

            _timer = new DispatcherTimer(DispatcherPriority.Background, dispatcher);
            _timer.Interval = TimeSpan.FromMilliseconds(40);
            _timer.Tick += delegate { Pump(); };

            _player.MediaOpened += delegate
            {
                _opened = true;
                Log.Write(string.Format(CultureInfo.InvariantCulture,
                    "music: opened duration={0} hasAudio={1} target={2}",
                    _player.NaturalDuration.HasTimeSpan ? _player.NaturalDuration.TimeSpan.ToString() : "?",
                    _player.HasAudio, _target));

                // A queued "user pressed pause" must survive the asynchronous open.
                if (_userPaused)
                {
                    try { _player.Pause(); } catch (Exception) { }
                }
            };
            _player.MediaFailed += delegate(object sender, ExceptionEventArgs e)
            {
                _opened = false;
                Log.Write("music: failed target=" + _target + ": "
                          + (e.ErrorException == null ? "?" : e.ErrorException.Message));

                // Media Foundation has no Ogg decoder (and friends). Ask the sidecar for a
                // converted copy once instead of leaving the desktop silent.
                if (_fallbackTried || _target == null) return;
                Func<string, string> fallback = FallbackUrl;
                if (fallback == null || !IsRemote(_target)) return;
                string address = fallback(_target);
                if (address == null) return;
                _fallbackTried = true;
                Log.Write("music: fallback transcode " + _target);
                PlayAddress(address, true);
            };
            _player.MediaEnded += delegate
            {
                Log.Write("music: ended " + _target);
                _timer.Stop();
                if (Ended != null) Ended();
            };

            SetVolume(config.GetInt("music_volume", 80));
        }

        /// <summary>positionMs, playing, durationMs - read from the player, never accumulated.</summary>
        public event Action<double, bool, double> Tick;
        public event Action Ended;

        /// <summary>
        /// Remote address -> loopback address that supplies Range/206 and a Referer. Null from the
        /// delegate means the sidecar is not up yet; the player waits for it.
        /// </summary>
        public Func<string, string> ProxyUrl;

        /// <summary>Remote address -> converted copy (ffmpeg), used when the player cannot decode.</summary>
        public Func<string, string> FallbackUrl;

        public string Target { get { return _target; } }

        /// <summary>What MediaPlayer is actually reading - the loopback proxy for remote tracks.</summary>
        public string Address { get { return _address; } }
        public bool IsOpen { get { return _opened; } }
        public bool Playing { get { return _opened && !_userPaused && !_policyPaused; } }

        public double PositionMs
        {
            get { return _player.Position.TotalMilliseconds; }
        }

        public double DurationMs
        {
            get { return _player.NaturalDuration.HasTimeSpan ? _player.NaturalDuration.TimeSpan.TotalMilliseconds : 0; }
        }

        public int VolumePercent
        {
            get { return (int)Math.Round(_volume * 100); }
        }

        public void SetVolume(int percent)
        {
            if (percent < 0) percent = 0;
            if (percent > 100) percent = 100;
            _volume = percent / 100.0;
            try { _player.Volume = _volume; } catch (Exception) { }
            Log.Write("music: volume=" + percent);
        }

        public void Open(string pathOrUrl, bool autoplay)
        {
            Uri uri;
            if (!Uri.TryCreate(pathOrUrl, UriKind.Absolute, out uri))
            {
                Log.Write("music: bad target " + pathOrUrl);
                return;
            }

            Close();
            _target = pathOrUrl;
            _address = null;
            _fallbackTried = false;
            _userPaused = false;
            _policyPaused = false;
            _opened = false;
            _ticks = 0;

            // A remote track goes through the sidecar's proxy: Media Foundation opens with
            // `Range: bytes=0-`, needs 206, and many hosts refuse without their own Referer.
            // At startup the sidecar is still coming up, so wait for it instead of failing.
            if (IsRemote(pathOrUrl))
            {
                _pending = pathOrUrl;
                _pendingAt = DateTime.UtcNow;
                if (!_timer.IsEnabled) _timer.Start();
                TryStartPending(autoplay);
                return;
            }

            PlayAddress(pathOrUrl, autoplay);
        }

        /// <summary>Starts a remote track once the proxy can answer; otherwise the next tick tries again.</summary>
        private void TryStartPending(bool autoplay)
        {
            if (_pending == null) return;
            string address = null;
            Func<string, string> proxy = ProxyUrl;
            if (proxy != null) address = proxy(_pending);

            if (address == null)
            {
                // Six seconds covers a cold sidecar start; after that play it the hard way, so a
                // missing sidecar degrades to a plain (possibly unseekable) connection.
                if ((DateTime.UtcNow - _pendingAt).TotalSeconds < 6) return;
                address = _pending;
                Log.Write("music: no proxy after 6s, opening " + _pending + " directly");
            }
            else
            {
                Log.Write("music: via proxy " + _pending);
            }

            _pending = null;
            PlayAddress(address, autoplay);
        }

        private void PlayAddress(string address, bool autoplay)
        {
            Uri uri;
            if (!Uri.TryCreate(address, UriKind.Absolute, out uri))
            {
                Log.Write("music: bad address " + address);
                return;
            }
            _address = address;
            _opened = false;
            try
            {
                _player.Open(uri);
            }
            catch (Exception ex)
            {
                Log.Write("music: open threw for " + _target + ": " + ex.Message);
                return;
            }
            if (autoplay) Play();
            if (!_timer.IsEnabled) _timer.Start();
            Log.Write("music: open " + _target);
        }

        private static bool IsRemote(string target)
        {
            return target.StartsWith("http://", StringComparison.OrdinalIgnoreCase)
                   || target.StartsWith("https://", StringComparison.OrdinalIgnoreCase);
        }

        public void Play()
        {
            _userPaused = false;
            _policyPaused = false;
            if (_target == null) return;
            try { _player.Play(); } catch (Exception ex) { Log.Write("music: play failed: " + ex.Message); }
            if (!_timer.IsEnabled) _timer.Start();
        }

        public void Pause()
        {
            if (IsPausedByUser) return;
            _userPaused = true;
            try { _player.Pause(); } catch (Exception) { }
            Log.Write("music: paused by user");
        }

        public bool IsPausedByUser { get { return _userPaused; } }

        public void Toggle()
        {
            if (IsPausedByUser) Play(); else Pause();
        }

        public void Seek(double positionMs)
        {
            if (_target == null) return;
            if (positionMs < 0) positionMs = 0;
            if (DurationMs > 0 && positionMs > DurationMs) positionMs = DurationMs;
            try
            {
                _player.Position = TimeSpan.FromMilliseconds(positionMs);
                Log.Write(string.Format(CultureInfo.InvariantCulture, "music: seek {0:0}ms", positionMs));
            }
            catch (Exception ex) { Log.Write("music: seek failed: " + ex.Message); }
        }

        /// <summary>Policy suspension (lock screen): remembers whether it may resume later.</summary>
        public void Suspend()
        {
            if (_policyPaused || _userPaused || _target == null) return;
            _policyPaused = true;
            try { _player.Pause(); } catch (Exception) { }
            Log.Write("music: paused by policy");
        }

        public void Unsuspend()
        {
            if (!_policyPaused) return;
            _policyPaused = false;
            if (_userPaused) return;
            try { _player.Play(); } catch (Exception) { }
            Log.Write("music: resumed from policy");
        }

        public bool PausesOnLock { get { return _pauseOnLock; } }

        private void Pump()
        {
            if (_pending != null)
            {
                TryStartPending(!_userPaused);
                return;
            }
            if (!_opened) return;
            if (Tick != null)
            {
                try { Tick(PositionMs, Playing, DurationMs); }
                catch (Exception ex) { Log.Write("music: tick handler failed: " + ex.Message); }
            }
            _ticks++;
            if (_ticks % 25 == 0)   // 40 ms * 25 = 1 s of log, not 25 lines per second
            {
                Log.Write(string.Format(CultureInfo.InvariantCulture,
                    "music: tick position={0:hh\\:mm\\:ss\\.ff} playing={1}", _player.Position, Playing));
            }
        }

        private void Close()
        {
            _timer.Stop();
            _pending = null;
            try
            {
                _player.Stop();
                _player.Close();
            }
            catch (Exception) { }
            _opened = false;
        }

        public void Dispose()
        {
            Close();
            try { _player.Close(); } catch (Exception) { }
        }
    }
}
