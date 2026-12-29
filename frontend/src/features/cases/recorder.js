// The own voice of a person (Module 9): MediaRecorder of the browser, nothing else. One microphone OR one sound at a time in the whole app
// (features/assist/audio.js). The website does not turn a recording into text; an admin listens to it.
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import API from '../../api';
import { micEnded, micStarted } from '../assist/audio';

const TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];
// The type this browser records, or null: then the button is not shown.
export function recordingType() {
  if (typeof window === 'undefined' || typeof window.MediaRecorder !== 'function' || !navigator.mediaDevices?.getUserMedia) return null;
  return TYPES.find((type) => window.MediaRecorder.isTypeSupported(type)) ?? null;
}
export const recordingUrl = (caseId, id) => `${API.defaults.baseURL}/cases/${encodeURIComponent(caseId)}/recordings/${encodeURIComponent(id)}/file`;

// state: 'idle' | 'asking' | 'recording' | 'done'; result: { blob, url, seconds }
export function useRecorder({ maxSeconds, bitsPerSecond }) {
  const id = `rec${useId()}`;
  const [state, setState] = useState('idle');
  const [seconds, setSeconds] = useState(0);
  const [result, setResult] = useState(null);
  const [failed, setFailed] = useState(false);
  const active = useRef(null); // { recorder, stream, timer }
  const left = useRef(false);

  const release = useCallback(() => {
    if (!active.current) return;
    clearInterval(active.current.timer);
    active.current.stream.getTracks().forEach((track) => track.stop()); // the light of the microphone goes off
    active.current = null;
    micEnded(id);
  }, [id]);
  const stop = useCallback(() => { if (active.current?.recorder.state !== 'inactive') active.current?.recorder.stop(); }, []);
  useEffect(() => { left.current = false; return () => { left.current = true; release(); }; }, [release]); // leaving the page stops the microphone
  useEffect(() => () => { if (result) URL.revokeObjectURL(result.url); }, [result]);

  const start = async () => {
    setFailed(false);
    setResult(null);
    setSeconds(0);
    setState('asking');
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (left.current) { stream.getTracks().forEach((track) => track.stop()); return; }
      const recorder = new window.MediaRecorder(stream, { mimeType: recordingType(), audioBitsPerSecond: bitsPerSecond });
      const parts = [];
      const begun = Date.now();
      const passed = () => Math.min(maxSeconds, Math.max(1, Math.round((Date.now() - begun) / 1000)));
      recorder.ondataavailable = (e) => { if (e.data?.size) parts.push(e.data); };
      recorder.onstop = () => {
        release();
        if (left.current) return;
        const blob = new Blob(parts, { type: recorder.mimeType });
        setSeconds(passed());
        setResult({ blob, url: URL.createObjectURL(blob), seconds: passed() });
        setState('done');
      };
      recorder.start();
      const timer = setInterval(() => {
        setSeconds(passed());
        if (Date.now() - begun >= maxSeconds * 1000) stop();
      }, 500);
      active.current = { recorder, stream, timer };
      micStarted(id, stop); // a sound or voice typing that starts now stops this recording
      setState('recording');
    } catch {
      stream?.getTracks().forEach((track) => track.stop());
      if (left.current) return;
      setFailed(true);
      setState('idle');
    }
  };
  const clear = () => { setResult(null); setState('idle'); };
  return { state, seconds, result, failed, start, stop, clear };
}
