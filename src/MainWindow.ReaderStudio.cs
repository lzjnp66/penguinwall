using System;
using System.Collections.Generic;

namespace PenguinWall
{
    /// <summary>§3.6 R4 阅读写源工作台 AI 写/修源与 Legado 复杂规则改写桥接（复用 LlmConfig 密钥库，密钥永不回传前端或落日志）。</summary>
    internal sealed partial class MainWindow
    {
        private bool _readerAiBusy;

        private void HandleReaderAiAssist(Dictionary<string, object> message)
        {
            if (!_engine.Config.GetBool("reader_enabled", true))
            {
                SendReaderAiAssistError("阅读功能已关闭（reader_enabled=0）", false);
                return;
            }
            if (!_engine.Config.GetBool("video_ai_assist", true))
            {
                SendReaderAiAssistError("AI 辅助写源已关闭（video_ai_assist=0）", true);
                return;
            }
            if (_readerAiBusy)
            {
                Toast("上一轮 AI 书源改写/生成还在进行，请稍候", "info");
                return;
            }
            if (_engine.Core == null || !_engine.Core.Ready)
            {
                SendReaderAiAssistError("边车未就绪，请稍后再试", false);
                return;
            }
            if (_llm == null)
            {
                SendReaderAiAssistError("大模型配置模块未初始化", false);
                return;
            }

            LlmProfile profile = _llm.Current;
            string key = _llm.Key(profile.Id) ?? "";
            string baseUrl = profile.Base ?? "";
            string model = profile.Model ?? "";
            bool keyRequired = _llm.KeyRequired(profile.Id);

            if (baseUrl.Length == 0)
            {
                SendReaderAiAssistError("还没填大模型接口地址：请先去「AI 工作台」配置服务商与接口地址", false);
                return;
            }
            if (model.Length == 0)
            {
                SendReaderAiAssistError("还没填模型名：请先去「AI 工作台」选择或输入模型名", false);
                return;
            }
            if (key.Length == 0 && keyRequired)
            {
                SendReaderAiAssistError("还没填 API Key：请先去「AI 工作台」填写密钥（DPAPI 加密保存，不进日志）", false);
                return;
            }

            string mode = (Str(message, "mode") ?? "rewrite").Trim().ToLowerInvariant();
            if (mode != "fix" && mode != "generate") mode = "rewrite";

            string bookType = (Str(message, "bookType") ?? "text").Trim().ToLowerInvariant();
            if (bookType != "comic") bookType = "text";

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
            request["bookType"] = bookType;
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

            object rewriteObj;
            if (message.TryGetValue("needsRewrite", out rewriteObj) && rewriteObj != null)
                request["needsRewrite"] = rewriteObj;

            _readerAiBusy = true;
            Log.Write("book-ai: request mode=" + mode + " type=" + bookType + " model=" + model);

            _engine.Core.GenerateBookSource(request, delegate(Dictionary<string, object> result, string error)
            {
                Dispatcher.BeginInvoke(new Action(delegate
                {
                    _readerAiBusy = false;
                    Dictionary<string, object> reply = new Dictionary<string, object>();
                    reply["type"] = "readerAiAssistResult";
                    if (error != null || result == null)
                    {
                        string msg = error ?? "大模型未返回有效书源";
                        Log.Write("book-ai: failed " + msg);
                        reply["ok"] = false;
                        reply["error"] = msg;
                    }
                    else
                    {
                        string usedModel = Str(result, "usedModel") ?? model;
                        Log.Write("book-ai: ok mode=" + mode + " model=" + usedModel
                            + " prompt=" + (Str(result, "promptVersion") ?? "?"));
                        reply["ok"] = true;
                        object val;
                        if (result.TryGetValue("source", out val)) reply["source"] = val;
                        if (result.TryGetValue("json", out val)) reply["json"] = val;
                        if (result.TryGetValue("warnings", out val)) reply["warnings"] = val;
                        if (result.TryGetValue("needsRewrite", out val)) reply["needsRewrite"] = val;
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

        private void SendReaderAiAssistError(string error, bool aiAssistDisabled)
        {
            Dictionary<string, object> reply = new Dictionary<string, object>();
            reply["type"] = "readerAiAssistResult";
            reply["ok"] = false;
            reply["error"] = error;
            if (aiAssistDisabled) reply["aiAssistDisabled"] = true;
            Send(reply);
        }
    }
}
