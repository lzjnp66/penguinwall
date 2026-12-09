using System;
using System.Collections.Generic;
using System.Globalization;
using System.Speech.Synthesis;
using System.Windows.Threading;

namespace PenguinWall
{
    /// <summary>
    /// Windows 离线 TTS（System.Speech.Synthesis）朗读控制引擎（§3.6 R2）。
    /// 懒初始化：未启动听书且未查询语音包前绝不实例化 SpeechSynthesizer，零空闲开销。
    /// 严格 C# 5。
    /// </summary>
    internal sealed class ReaderTtsEngine : IDisposable
    {
        private readonly object _gate = new object();
        private readonly Dispatcher _dispatcher;
        private readonly DispatcherTimer _sleepTimer;

        private SpeechSynthesizer _synth;
        private Prompt _currentPrompt;
        private bool _disposed;
        private bool _active;
        private bool _paused;
        private int _sessionGen;

        private string _bookId = "";
        private int _chapterIndex;
        private string _chapterTitle = "";
        private List<string> _paragraphs = new List<string>();
        private int _paragraphIndex;
        private int _rate;
        private string _voiceName = "";
        private int _sleepMinutes;
        private DateTime _sleepUntilUtc = DateTime.MinValue;
        private string _lastError = "";

        public event Action StateChanged;
        public event Action ChapterEnded;

        public ReaderTtsEngine(Dispatcher dispatcher)
        {
            _dispatcher = dispatcher;
            _sleepTimer = new DispatcherTimer(DispatcherPriority.Background, dispatcher);
            _sleepTimer.Interval = TimeSpan.FromSeconds(1);
            _sleepTimer.Tick += delegate { OnSleepTick(); };
        }

        public bool IsActive { get { return _active; } }
        public bool IsPlaying { get { return _active && !_paused; } }
        public bool IsPaused { get { return _active && _paused; } }
        public int Rate { get { return _rate; } }
        public string VoiceName { get { return _voiceName; } }

        private SpeechSynthesizer EnsureSynth()
        {
            if (_disposed) return null;
            if (_synth == null)
            {
                _synth = new SpeechSynthesizer();
                _synth.SetOutputToDefaultAudioDevice();
                _synth.SpeakCompleted += OnSpeakCompleted;
            }
            return _synth;
        }

        public Dictionary<string, object> GetVoicesPayload()
        {
            List<object> list = new List<object>();
            bool hasZh = false;
            string err = "";
            try
            {
                SpeechSynthesizer synth = EnsureSynth();
                if (synth != null)
                {
                    foreach (InstalledVoice iv in synth.GetInstalledVoices())
                    {
                        if (iv == null || !iv.Enabled || iv.VoiceInfo == null) continue;
                        VoiceInfo info = iv.VoiceInfo;
                        string culture = info.Culture != null ? info.Culture.Name : "";
                        bool isZh = culture.StartsWith("zh", StringComparison.OrdinalIgnoreCase);
                        if (isZh) hasZh = true;
                        Dictionary<string, object> item = new Dictionary<string, object>();
                        item["name"] = info.Name ?? "";
                        item["culture"] = culture;
                        item["gender"] = info.Gender.ToString();
                        item["isZh"] = isZh;
                        list.Add(item);
                    }
                }
            }
            catch (Exception ex)
            {
                err = ex.Message;
                Log.Write("reader: tts GetInstalledVoices failed: " + ex.Message);
            }

            Dictionary<string, object> payload = new Dictionary<string, object>();
            payload["voices"] = list.ToArray();
            payload["hasZhVoice"] = hasZh;
            payload["error"] = err;
            return payload;
        }

        public void Start(string bookId, int chapterIndex, string chapterTitle, IList<string> paragraphs, int startParagraph, int rate, string voiceName)
        {
            List<string> clean = new List<string>();
            if (paragraphs != null)
            {
                for (int i = 0; i < paragraphs.Count; i++)
                {
                    string p = (paragraphs[i] ?? "").Trim();
                    if (p.Length > 0) clean.Add(p);
                }
            }
            if (clean.Count == 0)
            {
                _lastError = "本章没有可朗读的文字内容";
                NotifyState();
                return;
            }

            int clampedIdx = startParagraph;
            if (clampedIdx < 0) clampedIdx = 0;
            if (clampedIdx >= clean.Count) clampedIdx = clean.Count - 1;

            lock (_gate)
            {
                _bookId = bookId ?? "";
                _chapterIndex = chapterIndex;
                _chapterTitle = chapterTitle ?? "";
                _paragraphs = clean;
                _paragraphIndex = clampedIdx;
                _rate = ReaderAudioPolicy.ClampTtsRate(rate);
                _voiceName = (voiceName ?? "").Trim();
                _lastError = "";
                _active = true;
                _paused = false;
                SpeakCurrentLocked();
            }
            NotifyState();
        }

        public void Pause()
        {
            lock (_gate)
            {
                if (!_active || _paused || _synth == null) return;
                try
                {
                    _synth.Pause();
                    _paused = true;
                }
                catch (Exception ex)
                {
                    Log.Write("reader: tts pause failed: " + ex.Message);
                }
            }
            NotifyState();
        }

        public void Resume()
        {
            lock (_gate)
            {
                if (!_active || !_paused || _synth == null) return;
                try
                {
                    _synth.Resume();
                    _paused = false;
                }
                catch (Exception ex)
                {
                    Log.Write("reader: tts resume failed: " + ex.Message);
                }
            }
            NotifyState();
        }

        public void Stop(string reason)
        {
            bool changed = false;
            lock (_gate)
            {
                if (_active || _paused) changed = true;
                _sessionGen++;
                _active = false;
                _paused = false;
                CancelSynthLocked();
                StopSleepTimerLocked();
            }
            if (changed)
            {
                Log.Write("reader: tts stopped (" + (reason ?? "manual") + ")");
                NotifyState();
            }
        }

        public void PrevParagraph()
        {
            lock (_gate)
            {
                if (!_active || _paragraphs.Count == 0) return;
                _paragraphIndex = Math.Max(0, _paragraphIndex - 1);
                _paused = false;
                SpeakCurrentLocked();
            }
            NotifyState();
        }

        public void NextParagraph()
        {
            lock (_gate)
            {
                if (!_active || _paragraphs.Count == 0) return;
                if (_paragraphIndex + 1 < _paragraphs.Count)
                {
                    _paragraphIndex++;
                    _paused = false;
                    SpeakCurrentLocked();
                }
                else
                {
                    _sessionGen++;
                    _active = false;
                    _paused = false;
                    CancelSynthLocked();
                    RaiseChapterEnded();
                }
            }
            NotifyState();
        }

        public void JumpParagraph(int index)
        {
            lock (_gate)
            {
                if (!_active || _paragraphs.Count == 0) return;
                if (index < 0) index = 0;
                if (index >= _paragraphs.Count) index = _paragraphs.Count - 1;
                _paragraphIndex = index;
                _paused = false;
                SpeakCurrentLocked();
            }
            NotifyState();
        }

        public void SetRate(int rate)
        {
            int clamped = ReaderAudioPolicy.ClampTtsRate(rate);
            lock (_gate)
            {
                _rate = clamped;
                if (_active && !_paused && _paragraphs.Count > 0)
                {
                    SpeakCurrentLocked();
                }
            }
            NotifyState();
        }

        public void SetVoice(string voiceName)
        {
            string clean = (voiceName ?? "").Trim();
            lock (_gate)
            {
                _voiceName = clean;
                if (_active && !_paused && _paragraphs.Count > 0)
                {
                    SpeakCurrentLocked();
                }
            }
            NotifyState();
        }

        public void SetSleepMinutes(int minutes)
        {
            int m = minutes < 0 ? 0 : (minutes > 240 ? 240 : minutes);
            lock (_gate)
            {
                _sleepMinutes = m;
                if (m <= 0)
                {
                    StopSleepTimerLocked();
                }
                else
                {
                    _sleepUntilUtc = DateTime.UtcNow.AddMinutes(m);
                    _dispatcher.BeginInvoke(new Action(delegate
                    {
                        if (!_disposed && !_sleepTimer.IsEnabled) _sleepTimer.Start();
                    }));
                }
            }
            NotifyState();
        }

        public Dictionary<string, object> BuildStatePayload()
        {
            lock (_gate)
            {
                Dictionary<string, object> d = new Dictionary<string, object>();
                d["engine"] = "sapi";
                d["active"] = _active;
                d["playing"] = _active && !_paused;
                d["paused"] = _paused;
                d["bookId"] = _bookId;
                d["chapterIndex"] = _chapterIndex;
                d["chapterTitle"] = _chapterTitle;
                d["paragraphIndex"] = _paragraphIndex;
                d["paragraphCount"] = _paragraphs.Count;
                d["rate"] = _rate;
                d["voice"] = _voiceName;
                d["sleepMinutes"] = _sleepMinutes;
                int remainSec = 0;
                if (_sleepMinutes > 0 && _sleepUntilUtc > DateTime.UtcNow)
                {
                    remainSec = (int)Math.Ceiling((_sleepUntilUtc - DateTime.UtcNow).TotalSeconds);
                }
                d["sleepRemainingSec"] = remainSec;
                d["error"] = _lastError;
                return d;
            }
        }

        private void CancelSynthLocked()
        {
            if (_synth == null) return;
            try
            {
                // SAPI5 在暂停态直接 SpeakAsyncCancelAll 可能阻塞，先 Resume 再 Cancel。
                if (_synth.State == SynthesizerState.Paused) _synth.Resume();
                _synth.SpeakAsyncCancelAll();
            }
            catch (Exception ex)
            {
                Log.Write("reader: tts cancel failed: " + ex.Message);
            }
        }

        private void SpeakCurrentLocked()
        {
            SpeechSynthesizer synth = EnsureSynth();
            if (synth == null) return;
            if (_paragraphIndex < 0 || _paragraphIndex >= _paragraphs.Count) return;

            _sessionGen++;
            int gen = _sessionGen;
            CancelSynthLocked();

            try
            {
                synth.Rate = _rate;
                if (!string.IsNullOrEmpty(_voiceName))
                {
                    try { synth.SelectVoice(_voiceName); }
                    catch (Exception ex) { Log.Write("reader: tts select voice '" + _voiceName + "' failed: " + ex.Message); }
                }
                string text = _paragraphs[_paragraphIndex];
                _currentPrompt = synth.SpeakAsync(text);
                if (gen != _sessionGen) return;
            }
            catch (Exception ex)
            {
                _lastError = "离线朗读失败：" + ex.Message;
                _active = false;
                _paused = false;
                Log.Write("reader: tts speak failed: " + ex.Message);
            }
        }

        private void OnSpeakCompleted(object sender, SpeakCompletedEventArgs e)
        {
            if (_disposed) return;
            if (e != null && e.Cancelled) return;

            bool chapterDone = false;
            bool stateDirty = false;
            lock (_gate)
            {
                if (!_active || _paused) return;
                if (_currentPrompt != null && e != null && e.Prompt != _currentPrompt) return;
                if (e != null && e.Error != null)
                {
                    _lastError = "离线朗读错误：" + e.Error.Message;
                    _active = false;
                    _paused = false;
                    stateDirty = true;
                }
                else if (_paragraphIndex + 1 < _paragraphs.Count)
                {
                    _paragraphIndex++;
                    SpeakCurrentLocked();
                    stateDirty = true;
                }
                else
                {
                    _active = false;
                    _paused = false;
                    stateDirty = true;
                    chapterDone = true;
                }
            }

            if (stateDirty) NotifyState();
            if (chapterDone) RaiseChapterEnded();
        }

        private void StopSleepTimerLocked()
        {
            _sleepMinutes = 0;
            _sleepUntilUtc = DateTime.MinValue;
            _dispatcher.BeginInvoke(new Action(delegate
            {
                if (_sleepTimer.IsEnabled) _sleepTimer.Stop();
            }));
        }

        private void OnSleepTick()
        {
            bool shouldStop = false;
            lock (_gate)
            {
                if (_sleepMinutes > 0 && DateTime.UtcNow >= _sleepUntilUtc)
                {
                    shouldStop = true;
                }
            }
            if (shouldStop)
            {
                Stop("sleep-timer");
            }
            else if (_active)
            {
                NotifyState();
            }
        }

        private void NotifyState()
        {
            if (_disposed) return;
            _dispatcher.BeginInvoke(new Action(delegate
            {
                if (!_disposed && StateChanged != null) StateChanged();
            }));
        }

        private void RaiseChapterEnded()
        {
            if (_disposed) return;
            _dispatcher.BeginInvoke(new Action(delegate
            {
                if (!_disposed && ChapterEnded != null) ChapterEnded();
            }));
        }

        public void Dispose()
        {
            lock (_gate)
            {
                if (_disposed) return;
                _disposed = true;
                _sessionGen++;
                _active = false;
                _paused = false;
                CancelSynthLocked();
                if (_synth != null)
                {
                    try { _synth.Dispose(); } catch (Exception) { }
                    _synth = null;
                }
            }
            _dispatcher.BeginInvoke(new Action(delegate
            {
                if (_sleepTimer.IsEnabled) _sleepTimer.Stop();
            }));
        }
    }
}
