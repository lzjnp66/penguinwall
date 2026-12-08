using System;
using System.Collections.Generic;

namespace PenguinWall
{
    /// <summary>§3.5 V4 写源工作台 AI 辅助写/修源桥接（复用 LlmConfig 密钥库，密钥永不回传前端或落日志）。</summary>
    internal sealed partial class MainWindow
    {
        private bool _videoAiBusy;

        private void HandleVideoAiAssist(Dictionary<string, object> message)
        {
            if (!_engine.Config.GetBool("video_enabled", true))
            {
                SendVideoAiAssistError("影视功能已关闭（video_enabled=0）", false);
                return;
            }
            if (!_engine.Config.GetBool("video_ai_assist", true))
            {
                SendVideoAiAssistError("AI 辅助写源已关闭（video_ai_assist=0）", true);
                return;
            }
            if (_videoAiBusy)
            {
                Toast("上一轮 AI 写/修源还在生成，请稍候", "info");
                return;
            }
            if (_engine.Core == null || !_engine.Core.Ready)
            {
                SendVideoAiAssistError("边车未就绪，请稍后再试", false);
                return;
            }
            if (_llm == null)
            {
                SendVideoAiAssistError("大模型配置模块未初始化", false);
                return;
            }

            LlmProfile profile = _llm.Current;
            string key = _llm.Key(profile.Id) ?? "";
            string baseUrl = profile.Base ?? "";
            string model = profile.Model ?? "";
            bool keyRequired = _llm.KeyRequired(profile.Id);

            if (baseUrl.Length == 0)
            {
                SendVideoAiAssistError("还没填大模型接口地址：请先去「AI 工作台」配置服务商与接口地址", false);
                return;
            }
            if (model.Length == 0)
            {
                SendVideoAiAssistError("还没填模型名：请先去「AI 工作台」选择或输入模型名", false);
                return;
            }
            if (key.Length == 0 && keyRequired)
            {
                SendVideoAiAssistError("还没填 API Key：请先去「AI 工作台」填写密钥（DPAPI 加密保存，不进日志）", false);
                return;
            }

            string mode = (Str(message, "mode") ?? "generate").Trim().ToLowerInvariant();
            if (mode != "fix") mode = "generate";

            Dictionary<string, object> request = new Dictionary<string, object>();
            request["base"] = baseUrl;
            if (key.Length > 0) request["key"] = key;
            request["keyRequired"] = keyRequired;
            request["model"] = model;
            request["models"] = _llm.ModelChoices(profile.Id).ToArray();
            request["retry"] = _engine.Config.GetInt("llm_magpie_retry", 1) != 0;
            request["provider"] = profile.Id;
            request["maxTokens"] = Math.Min(16000, Math.Max(1024, _engine.Config.GetInt("llm_tokens", 8192)));
            request["timeoutMs"] = _engine.Config.GetInt("llm_timeout", 300) * 1000;
            request["mode"] = mode;
            request["baseUrl"] = Str(message, "baseUrl") ?? "";
            request["sampleHtml"] = Str(message, "sampleHtml") ?? "";
            request["hint"] = Str(message, "hint") ?? "";

            object sourceObj;
            if (message.TryGetValue("source", out sourceObj) && sourceObj != null)
                request["source"] = sourceObj;

            object logsObj;
            if (message.TryGetValue("debugLogs", out logsObj) && logsObj != null)
                request["debugLogs"] = logsObj;

            object blockedObj;
            if (message.TryGetValue("blockedHosts", out blockedObj) && blockedObj != null)
                request["blockedHosts"] = blockedObj;

            _videoAiBusy = true;
            Log.Write("video-ai: request mode=" + mode + " model=" + model);

            _engine.Core.GenerateVideoSource(request, delegate(Dictionary<string, object> result, string error)
            {
                Dispatcher.BeginInvoke(new Action(delegate
                {
                    _videoAiBusy = false;
                    Dictionary<string, object> reply = new Dictionary<string, object>();
                    reply["type"] = "videoAiAssistResult";
                    if (error != null || result == null)
                    {
                        string msg = error ?? "大模型未返回有效影视源";
                        Log.Write("video-ai: failed " + msg);
                        reply["ok"] = false;
                        reply["error"] = msg;
                    }
                    else
                    {
                        string usedModel = Str(result, "usedModel") ?? model;
                        Log.Write("video-ai: ok mode=" + mode + " model=" + usedModel
                            + " prompt=" + (Str(result, "promptVersion") ?? "?"));
                        reply["ok"] = true;
                        object val;
                        if (result.TryGetValue("source", out val)) reply["source"] = val;
                        if (result.TryGetValue("json", out val)) reply["json"] = val;
                        if (result.TryGetValue("warnings", out val)) reply["warnings"] = val;
                        if (result.TryGetValue("summary", out val)) reply["summary"] = val;
                        if (result.TryGetValue("usedModel", out val)) reply["usedModel"] = val;
                        if (result.TryGetValue("promptVersion", out val)) reply["promptVersion"] = val;
                        if (result.TryGetValue("qualityRetried", out val)) reply["qualityRetried"] = val;
                        if (result.TryGetValue("retried", out val)) reply["retried"] = val;
                        if (result.TryGetValue("ms", out val)) reply["ms"] = val;
                    }
                    Send(reply);
                }));
            });
        }

        private void SendVideoAiAssistError(string error, bool aiAssistDisabled)
        {
            Dictionary<string, object> reply = new Dictionary<string, object>();
            reply["type"] = "videoAiAssistResult";
            reply["ok"] = false;
            reply["error"] = error;
            if (aiAssistDisabled) reply["aiAssistDisabled"] = true;
            Send(reply);
        }
    }
}
