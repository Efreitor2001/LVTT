'use client';

import {useCallback, useEffect, useRef, useState} from 'react';
import {isBuiltInSound} from '../lib/game/assets';
import {HttpFailure,retryTransfer} from '../lib/client/http';

function makeWeather(context: AudioContext, sound: string) {
  const buffer = context.createBuffer(1, context.sampleRate * 3, context.sampleRate);
  const samples = buffer.getChannelData(0);
  let previous = 0;
  for (let i = 0; i < samples.length; i++) {
    const white = Math.random() * 2 - 1;
    previous = (previous + .02 * white) / 1.02;
    samples[i] = sound === 'rain' ? white * .15 : previous * 2;
  }
  return buffer;
}

export function useTableAudio(sound: string, startedAt: number | undefined, notify: (message: string) => void) {
  const contextRef = useRef<AudioContext | null>(null);
  const outputRef = useRef<GainNode | null>(null);
  const volumeRef = useRef(100);
  const cached = useRef<{sound: string; buffer: AudioBuffer} | null>(null);
  const [volume, setVolume] = useState(100);
  const [muted, setMuted] = useState(false);
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState('');
  const [retry, setRetry] = useState(0);

  const updateVolume = useCallback((value: number) => {
    if (!Number.isFinite(value)) return;
    const next = Math.min(100, Math.max(0, Math.round(value)));
    volumeRef.current = next;
    setVolume(next);
    const context = contextRef.current, output = outputRef.current;
    if (context && output) {
      const now = context.currentTime;
      output.gain.cancelScheduledValues(now);
      output.gain.setTargetAtTime(next / 100, now, .035);
    }
  }, []);

  function changeVolume(value: number) {
    updateVolume(value);
    try {localStorage.setItem('lvt-ambience-volume', String(volumeRef.current));} catch {}
  }

  useEffect(() => {
    const update = requestAnimationFrame(() => {
      try {
        setMuted(localStorage.getItem('lvt-ambience-muted') === 'true');
        const saved = localStorage.getItem('lvt-ambience-volume');
        if (saved?.trim()) updateVolume(Number(saved));
      } catch {}
    });
    return () => {
      cancelAnimationFrame(update);
      const context = contextRef.current;
      contextRef.current = null;
      outputRef.current?.disconnect();
      outputRef.current = null;
      cached.current = null;
      if (context && context.state !== 'closed') void context.close().catch(() => {});
    };
  }, [updateVolume]);

  const unlock = useCallback(() => {
    try {
      const context = contextRef.current ?? new AudioContext();
      if (!contextRef.current) {
        const output = context.createGain();
        output.gain.value = volumeRef.current / 100;
        output.connect(context.destination);
        outputRef.current = output;
        contextRef.current = context;
        context.addEventListener('statechange', () => {if (contextRef.current === context) setReady(context.state === 'running');});
      }
      if (context.state === 'running') setReady(true);
      else void context.resume().then(() => {if (contextRef.current === context) setReady(context.state === 'running');}).catch(() => {});
    } catch {
      setReady(false);
    }
  }, []);

  useEffect(() => {
    if (muted || ready) return;
    const interact = (event: Event) => {
      if (event.isTrusted && !(event.target instanceof Element && event.target.closest('[data-audio-toggle]'))) unlock();
    };
    window.addEventListener('pointerup', interact, true);
    window.addEventListener('keydown', interact, true);
    window.addEventListener('click', interact, true);
    return () => {
      window.removeEventListener('pointerup', interact, true);
      window.removeEventListener('keydown', interact, true);
      window.removeEventListener('click', interact, true);
    };
  }, [muted, ready, unlock]);

  useEffect(() => {
    const context = contextRef.current, output = outputRef.current;
    if (!context || !output || muted || !ready || sound === 'none') return;
    const controller = new AbortController(), gain = context.createGain();
    let source: AudioBufferSourceNode | undefined, filter: BiquadFilterNode | undefined;
    async function play(context: AudioContext, output: GainNode) {
      try {
        const weather = isBuiltInSound(sound);
        let buffer = cached.current?.sound === sound ? cached.current.buffer : undefined;
        if (!buffer) {
          if (weather) buffer = makeWeather(context, sound);
          else {
            const bytes=await retryTransfer(async()=>{
              const response=await fetch(sound,{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(20_000)])});
              if(!response.ok)throw new HttpFailure('Звук кампании недоступен',response.status);
              return response.arrayBuffer();
            },controller.signal);
            buffer = await context.decodeAudioData(bytes);
          }
        }
        if (controller.signal.aborted || !buffer.duration) return;
        cached.current = {sound, buffer};
        source = context.createBufferSource();
        source.buffer = buffer;
        source.loop = true;
        gain.gain.value = weather ? .25 : .65;
        if (weather) {
          filter = context.createBiquadFilter();
          filter.type = 'lowpass';
          filter.frequency.value = sound === 'rain' ? 1600 : 450;
          source.connect(filter).connect(gain);
        } else source.connect(gain);
        gain.connect(output);
        const elapsed = startedAt ? Math.max(0, Date.now() - startedAt) / 1000 : 0;
        source.start(0, elapsed % buffer.duration);
        setPlaying(sound);
      } catch (error) {
        if (!controller.signal.aborted) {
          setPlaying('');
          notify(error instanceof DOMException&&error.name==='EncodingError'?'Браузер не смог прочитать формат звука':error instanceof Error?error.message:'Не удалось воспроизвести звук кампании');
        }
      }
    }
    void play(context, output);
    return () => {
      controller.abort();
      source?.stop();
      source?.disconnect();
      filter?.disconnect();
      gain.disconnect();
    };
  }, [sound, startedAt, muted, ready, retry, notify]);

  function toggle() {
    if (!ready || muted) {
      setMuted(false);
      try {localStorage.setItem('lvt-ambience-muted', 'false');} catch {}
      unlock();
      return;
    }
    if (sound !== 'none' && playing !== sound) {
      setRetry(value => value + 1);
      return;
    }
    setMuted(true);
    try {localStorage.setItem('lvt-ambience-muted', 'true');} catch {}
  }

  return {ready, muted, volume, changeVolume, playing: ready && !muted && sound !== 'none' && playing === sound, toggle};
}
