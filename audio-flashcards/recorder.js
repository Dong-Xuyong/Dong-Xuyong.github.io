/**
 * Local take recorder. Audio and video stay on device (IndexedDB). Sync stores
 * transcript, metrics, and metadata only.
 */
(function (root) {
  "use strict";

  var DB_NAME = "speaking-takes-v1";
  var MOCK_DB_NAME = "speaking-takes-mock-v1";
  var STORE = "audio";
  var mockMode = false;

  function setMockMode(on) {
    mockMode = !!on;
  }

  function dbName() {
    return mockMode ? MOCK_DB_NAME : DB_NAME;
  }

  function openDb() {
    return new Promise(function (resolve, reject) {
      if (!root.indexedDB) {
        reject(new Error("no-idb"));
        return;
      }
      var req = root.indexedDB.open(dbName(), 1);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }

  function idbPut(id, blob) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).put(blob, id);
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { reject(tx.error); };
      });
    });
  }

  function idbGet(id) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE, "readonly");
        var req = tx.objectStore(STORE).get(id);
        req.onsuccess = function () { resolve(req.result || null); };
        req.onerror = function () { reject(req.error); };
      });
    }).catch(function () { return null; });
  }

  function speechSupported() {
    return !!(root.SpeechRecognition || root.webkitSpeechRecognition);
  }

  function recorderSupported() {
    return !!(root.MediaRecorder && navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  }

  function pickMime(video) {
    if (!root.MediaRecorder || !MediaRecorder.isTypeSupported) return "";
    if (video) {
      if (MediaRecorder.isTypeSupported("video/webm;codecs=vp8,opus")) return "video/webm;codecs=vp8,opus";
      if (MediaRecorder.isTypeSupported("video/webm")) return "video/webm";
      if (MediaRecorder.isTypeSupported("video/mp4")) return "video/mp4";
    }
    if (MediaRecorder.isTypeSupported("audio/webm")) return "audio/webm";
    if (MediaRecorder.isTypeSupported("audio/mp4")) return "audio/mp4";
    return "";
  }

  function createSession() {
    var recorder = null;
    var chunks = [];
    var recognition = null;
    var finals = "";
    var interim = "";
    var transcript = "";
    var segments = [];
    var startedAt = 0;
    var stream = null;
    var wantSpeech = false;
    var speechLang = "en-US";
    var stopping = false;

    function currentTranscript() {
      return (finals + (interim ? " " + interim : "")).trim();
    }

    function attachRecognition() {
      if (!speechSupported() || stopping) return;
      var Ctor = root.SpeechRecognition || root.webkitSpeechRecognition;
      recognition = new Ctor();
      recognition.lang = speechLang;
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.onresult = function (ev) {
        var nextInterim = "";
        for (var i = ev.resultIndex; i < ev.results.length; i++) {
          var piece = ev.results[i][0] && ev.results[i][0].transcript ? ev.results[i][0].transcript : "";
          if (ev.results[i].isFinal) {
            finals = (finals + " " + piece).trim();
            var elapsed = Math.max(0, (Date.now() - startedAt) / 1000);
            var prev = segments.length ? segments[segments.length - 1].end : 0;
            var seg = root.TakeFeedback && root.TakeFeedback.segmentFromFinal
              ? root.TakeFeedback.segmentFromFinal(piece, elapsed, prev)
              : null;
            if (seg) segments.push(seg);
          } else nextInterim += piece + " ";
        }
        interim = nextInterim.trim();
        transcript = currentTranscript();
      };
      recognition.onend = function () {
        if (wantSpeech && !stopping) {
          try { recognition.start(); } catch (err) { /* already started */ }
        }
      };
      try { recognition.start(); } catch (err) { recognition = null; }
    }

    async function start(opts) {
      var options = opts || {};
      chunks = [];
      finals = "";
      interim = "";
      transcript = "";
      segments = [];
      stopping = false;
      startedAt = Date.now();
      speechLang = options.lang || "en-US";
      if (!recorderSupported()) throw new Error("Recording is not available in this browser.");
      stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: !!options.video,
      });
      var mime = pickMime(!!options.video);
      recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      recorder.ondataavailable = function (ev) {
        if (ev.data && ev.data.size) chunks.push(ev.data);
      };
      recorder.start();
      if (speechSupported()) {
        wantSpeech = true;
        attachRecognition();
      }
      return { speech: !!recognition, stream: stream, video: !!options.video };
    }

    function stopTracks() {
      if (stream) {
        stream.getTracks().forEach(function (t) { t.stop(); });
        stream = null;
      }
    }

    function stopRecognition() {
      wantSpeech = false;
      if (recognition) {
        try { recognition.stop(); } catch (err) { /* already stopped */ }
      }
    }

    function waitForFinal(ms) {
      return new Promise(function (resolve) {
        setTimeout(resolve, ms || 450);
      });
    }

    function stop() {
      stopping = true;
      stopRecognition();
      return waitForFinal(450).then(function () {
        transcript = currentTranscript();
        return new Promise(function (resolve) {
          if (!recorder) {
            stopTracks();
            resolve({ blob: null, transcript: transcript, durationSec: 0, speech: false, mimeType: "", segments: segments.slice() });
            return;
          }
          recorder.onstop = function () {
            var type = recorder.mimeType || (chunks[0] && chunks[0].type) || "audio/webm";
            var blob = chunks.length ? new Blob(chunks, { type: type }) : null;
            var durationSec = Math.max(0, (Date.now() - startedAt) / 1000);
            stopTracks();
            resolve({
              blob: blob,
              transcript: transcript,
              durationSec: durationSec,
              speech: speechSupported(),
              mimeType: type,
              segments: segments.slice(),
            });
          };
          try { recorder.stop(); } catch (err) {
            stopTracks();
            resolve({ blob: null, transcript: transcript, durationSec: 0, speech: false, mimeType: "", segments: segments.slice() });
          }
        });
      });
    }

    function abort() {
      stopping = true;
      stopRecognition();
      if (recorder && recorder.state !== "inactive") {
        try { recorder.stop(); } catch (err) { /* ignore */ }
      }
      stopTracks();
      recorder = null;
      chunks = [];
    }

    return { start: start, stop: stop, abort: abort };
  }

  async function decodePauses(blob) {
    if (!blob || !root.AudioContext && !root.webkitAudioContext) return null;
    try {
      var Ctx = root.AudioContext || root.webkitAudioContext;
      var ctx = new Ctx();
      var buf = await blob.arrayBuffer();
      var audio = await ctx.decodeAudioData(buf.slice(0));
      var data = audio.getChannelData(0);
      var pauses = root.TakeFeedback && root.TakeFeedback.pausesFromSilence
        ? root.TakeFeedback.pausesFromSilence(data, audio.sampleRate)
        : null;
      try { ctx.close(); } catch (err) { /* ignore */ }
      return pauses;
    } catch (err) {
      return null;
    }
  }

  root.TakeRecorder = {
    speechSupported: speechSupported,
    recorderSupported: recorderSupported,
    createSession: createSession,
    saveAudio: idbPut,
    loadAudio: idbGet,
    decodePauses: decodePauses,
    setMockMode: setMockMode,
    dbName: dbName,
  };
})(typeof window !== "undefined" ? window : globalThis);
