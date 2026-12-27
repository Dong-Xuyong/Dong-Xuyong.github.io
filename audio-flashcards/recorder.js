/**
 * Local take recorder. Audio stays on device (IndexedDB). Sync stores
 * transcript, metrics, and metadata only.
 */
(function (root) {
  "use strict";

  var DB_NAME = "speaking-takes-v1";
  var STORE = "audio";

  function openDb() {
    return new Promise(function (resolve, reject) {
      if (!root.indexedDB) {
        reject(new Error("no-idb"));
        return;
      }
      var req = root.indexedDB.open(DB_NAME, 1);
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

  function createSession() {
    var media = null;
    var recorder = null;
    var chunks = [];
    var recognition = null;
    var transcript = "";
    var startedAt = 0;
    var stream = null;

    async function start(opts) {
      var options = opts || {};
      chunks = [];
      transcript = "";
      startedAt = Date.now();
      if (!recorderSupported()) throw new Error("Recording is not available in this browser.");
      stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: !!options.video,
      });
      var mime = "";
      if (root.MediaRecorder.isTypeSupported) {
        if (MediaRecorder.isTypeSupported("audio/webm")) mime = "audio/webm";
        else if (MediaRecorder.isTypeSupported("audio/mp4")) mime = "audio/mp4";
      }
      recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      recorder.ondataavailable = function (ev) {
        if (ev.data && ev.data.size) chunks.push(ev.data);
      };
      recorder.start();
      if (speechSupported()) {
        var Ctor = root.SpeechRecognition || root.webkitSpeechRecognition;
        recognition = new Ctor();
        recognition.lang = options.lang || "en-US";
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.onresult = function (ev) {
          var text = "";
          for (var i = 0; i < ev.results.length; i++) {
            text += ev.results[i][0].transcript + " ";
          }
          transcript = text.trim();
          if (options.onTranscript) options.onTranscript(transcript);
        };
        try { recognition.start(); } catch (err) { recognition = null; }
      }
      return { speech: !!recognition };
    }

    function stopTracks() {
      if (stream) {
        stream.getTracks().forEach(function (t) { t.stop(); });
        stream = null;
      }
    }

    function stop() {
      return new Promise(function (resolve) {
        if (recognition) {
          try { recognition.stop(); } catch (err) { /* already stopped */ }
        }
        if (!recorder) {
          stopTracks();
          resolve({ blob: null, transcript: transcript, durationSec: 0, speech: false });
          return;
        }
        recorder.onstop = function () {
          var blob = chunks.length ? new Blob(chunks, { type: recorder.mimeType || "audio/webm" }) : null;
          var durationSec = Math.max(0, (Date.now() - startedAt) / 1000);
          stopTracks();
          resolve({
            blob: blob,
            transcript: transcript,
            durationSec: durationSec,
            speech: speechSupported(),
          });
        };
        try { recorder.stop(); } catch (err) {
          stopTracks();
          resolve({ blob: null, transcript: transcript, durationSec: 0, speech: false });
        }
      });
    }

    return { start: start, stop: stop };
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
  };
})(typeof window !== "undefined" ? window : globalThis);
