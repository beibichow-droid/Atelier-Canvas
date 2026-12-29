// Atelier Bridge for Unity. Installed by the Atelier desktop app into Packages/com.atelier.bridge.
// Runs inside the open Unity Editor: the app drops <id>.request.json into Library/AtelierBridge,
// and this bridge handles it on the editor update loop, in the scene the user has open.
// Model code is compiled by Unity from Assets/Editor/AtelierGenerated/AtelierScript.cs.
using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text;
using UnityEditor;
using UnityEditor.Compilation;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;

namespace Atelier
{
    [Serializable]
    internal class Request
    {
        public string requestId;
        public string action;
        public string workspace;
        public string previewPath;
        public string resultPath;
    }

    [InitializeOnLoad]
    public static class Bridge
    {
        const string Version = "2.0.0";
        const string RefreshedKey = "Atelier.Bridge.Refreshed";
        const string RefreshedAtKey = "Atelier.Bridge.RefreshedAt";
        static readonly string Mailbox = Path.Combine(Path.GetDirectoryName(Application.dataPath), "Library", "AtelierBridge");
        static readonly List<string> CompileErrors = new List<string>();
        static double nextPoll;
        static double nextBeat;

        static Bridge()
        {
            if (Application.isBatchMode) return;
            EditorApplication.update += Tick;
            CompilationPipeline.assemblyCompilationFinished += (assembly, messages) =>
            {
                foreach (var message in messages)
                {
                    if (message.type != CompilerMessageType.Error) continue;
                    var generated = (message.file ?? "").Replace('\\', '/').Contains("AtelierGenerated/");
                    CompileErrors.Add((generated ? "第 " + message.line + " 行: " : message.file + "(" + message.line + "): ") + message.message);
                }
            };
        }

        static void Tick()
        {
            var now = EditorApplication.timeSinceStartup;
            if (now < nextPoll) return;
            nextPoll = now + 0.25;
            try
            {
                Directory.CreateDirectory(Mailbox);
                if (now >= nextBeat)
                {
                    nextBeat = now + 2;
                    Write(Path.Combine(Mailbox, "heartbeat.json"), "{\"bridge\":\"" + Version + "\",\"app\":" + Quote(Application.unityVersion) + "}");
                }
                if (EditorApplication.isCompiling || EditorApplication.isUpdating) return;
                var file = Directory.GetFiles(Mailbox, "*.request.json").OrderBy(path => path).FirstOrDefault();
                if (file != null) Handle(file);
            }
            catch (Exception error)
            {
                Debug.LogException(error);
            }
        }

        static void Handle(string file)
        {
            var request = JsonUtility.FromJson<Request>(File.ReadAllText(file, Encoding.UTF8));
            if (request.action == "execute" && !Compiled(request.requestId))
            {
                // 先让 Unity 编译新写入的脚本；编译成功会重载域，之后再执行。
                if (SessionState.GetString(RefreshedKey, "") != request.requestId)
                {
                    SessionState.SetString(RefreshedKey, request.requestId);
                    SessionState.SetFloat(RefreshedAtKey, (float)EditorApplication.timeSinceStartup);
                    CompileErrors.Clear();
                    AssetDatabase.Refresh(ImportAssetOptions.ForceUpdate);
                    return;
                }
                var failed = CompileErrors.Count > 0 || EditorUtility.scriptCompilationFailed;
                if (!failed && EditorApplication.timeSinceStartup - SessionState.GetFloat(RefreshedAtKey, 0) < 30) return;
                File.Delete(file);
                Write(request.resultPath, "{\"ok\":false,\"error\":" + Quote(failed
                    ? "C# 编译失败：" + (CompileErrors.Count > 0 ? string.Join("\n", CompileErrors.Take(8).ToArray()) : "工程里有其它编译错误，请先在 Unity 控制台修复")
                    : "Unity 没有编译新脚本，请切换到 Unity 窗口后重试") + "}");
                return;
            }
            File.Delete(file);
            try
            {
                var value = "null";
                if (request.action == "execute") value = Encode(Execute(request), 0);
                else if (request.action == "preview") Preview(request.previewPath);
                Write(request.resultPath, "{\"ok\":true,\"state\":" + State() + ",\"value\":" + value + "}");
            }
            catch (Exception error)
            {
                var inner = error is TargetInvocationException && error.InnerException != null ? error.InnerException : error;
                Write(request.resultPath, "{\"ok\":false,\"error\":" + Quote(inner.GetType().Name + ": " + inner.Message) + "}");
            }
        }

        static Type Generated()
        {
            return AppDomain.CurrentDomain.GetAssemblies().Select(assembly => assembly.GetType("AtelierGenerated.AtelierScript", false)).FirstOrDefault(found => found != null);
        }

        static bool Compiled(string requestId)
        {
            var field = Generated()?.GetField("RequestId");
            return field != null && (field.GetValue(null) as string) == requestId;
        }

        static object Execute(Request request)
        {
            var atelier = new Dictionary<string, string> { { "workspace", request.workspace } };
            Undo.IncrementCurrentGroup();
            Undo.SetCurrentGroupName("Atelier");
            var value = Generated().GetMethod("Execute").Invoke(null, new object[] { atelier });
            SceneView.RepaintAll();
            EditorApplication.QueuePlayerLoopUpdate();
            return value;
        }

        static string State()
        {
            var active = SceneManager.GetActiveScene();
            var scenes = AssetDatabase.FindAssets("t:Scene", new[] { "Assets" }).Select(AssetDatabase.GUIDToAssetPath).Take(100)
                .Select(path => "{\"name\":" + Quote(path) + ",\"width\":0,\"height\":0,\"saved\":" + (path == active.path && active.isDirty ? "false" : "true") + "}");
            var objects = active.IsValid() ? active.GetRootGameObjects().Take(200).Select(item =>
                "{\"name\":" + Quote(item.name) + ",\"children\":" + item.transform.childCount + ",\"components\":[" +
                string.Join(",", item.GetComponents<Component>().Where(component => component != null).Select(component => Quote(component.GetType().Name)).ToArray()) + "]}") : Enumerable.Empty<string>();
            return "{\"version\":" + Quote(Application.unityVersion) +
                ",\"project\":" + Quote(Path.GetDirectoryName(Application.dataPath)) +
                ",\"documents\":[" + string.Join(",", scenes.ToArray()) + "]" +
                ",\"activeDocumentName\":" + (string.IsNullOrEmpty(active.path) ? Quote(active.name) : Quote(active.path)) +
                ",\"selected\":[" + string.Join(",", Selection.gameObjects.Take(50).Select(item => Quote(item.name)).ToArray()) + "]" +
                ",\"objects\":[" + string.Join(",", objects.ToArray()) + "]}";
        }

        static void Preview(string path)
        {
            // 优先用场景视图相机，得到用户正在看的画面。
            var camera = SceneView.lastActiveSceneView != null ? SceneView.lastActiveSceneView.camera : null;
            if (camera == null) camera = Camera.main ?? UnityEngine.Object.FindObjectOfType<Camera>();
            if (camera == null) throw new InvalidOperationException("场景里没有相机，也没有打开的场景视图");
            var texture = new RenderTexture(1280, 720, 24);
            var previous = camera.targetTexture;
            var aspect = camera.aspect;
            camera.targetTexture = texture;
            camera.aspect = 1280f / 720f;
            camera.Render();
            RenderTexture.active = texture;
            var image = new Texture2D(texture.width, texture.height, TextureFormat.RGB24, false);
            image.ReadPixels(new Rect(0, 0, texture.width, texture.height), 0, 0);
            image.Apply();
            camera.targetTexture = previous;
            camera.aspect = aspect;
            RenderTexture.active = null;
            File.WriteAllBytes(path, image.EncodeToPNG());
            UnityEngine.Object.DestroyImmediate(image);
            UnityEngine.Object.DestroyImmediate(texture);
        }

        static string Encode(object value, int depth)
        {
            if (value == null) return "null";
            if (depth > 6) return Quote(value.ToString());
            if (value is string) return Quote((string)value);
            if (value is bool) return (bool)value ? "true" : "false";
            if (value is UnityEngine.Object) return Quote(((UnityEngine.Object)value).name);
            if (value.GetType().IsPrimitive || value is decimal) return Convert.ToString(value, CultureInfo.InvariantCulture);
            if (value is IDictionary)
            {
                var entries = new List<string>();
                foreach (DictionaryEntry entry in (IDictionary)value) entries.Add(Quote(Convert.ToString(entry.Key, CultureInfo.InvariantCulture)) + ":" + Encode(entry.Value, depth + 1));
                return "{" + string.Join(",", entries.ToArray()) + "}";
            }
            if (value is IEnumerable)
            {
                var items = new List<string>();
                foreach (var item in (IEnumerable)value) items.Add(Encode(item, depth + 1));
                return "[" + string.Join(",", items.ToArray()) + "]";
            }
            return Quote(value.ToString());
        }

        static string Quote(string text)
        {
            var builder = new StringBuilder("\"");
            foreach (var character in text ?? "")
            {
                if (character == '"' || character == '\\') builder.Append('\\').Append(character);
                else if (character < ' ' || character == '\u2028' || character == '\u2029') builder.Append("\\u").Append(((int)character).ToString("x4"));
                else builder.Append(character);
            }
            return builder.Append('"').ToString();
        }

        static void Write(string path, string text)
        {
            var temporary = path + ".tmp";
            File.WriteAllText(temporary, text, new UTF8Encoding(false));
            if (File.Exists(path)) File.Delete(path);
            File.Move(temporary, path);
        }
    }
}
