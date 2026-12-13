'use client';

import {useCallback, useEffect, useRef, useState} from 'react';
import {isBuiltInSound} from '../lib/game/assets';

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
  const cached = useRef<{sound: string; buffer: AudioBuffer} | null>(null);
  const [muted, setMuted] = useState(false);
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const update = requestAnimationFrame(() => {
      try {setMuted(localStorage.getItem('lvt-ambience-muted') === 'true');} catch {}
    });
    return () => {
      cancelAnimationFrame(update);
      const context = contextRef.current;
      contextRef.current = null;
      cached.current = null;
      if (context && context.state !== 'closed') void context.close().catch(() => {});
    };
  }, []);

  const unlock = useCallback(() => {
    try {
      const context = contextRef.current ?? new AudioContext();
      if (!contextRef.current) {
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
    const context = contextRef.current;
    if (!context || muted || !ready || sound === 'none') return;
    const controller = new AbortController(), gain = context.createGain();
    let source: AudioBufferSourceNode | undefined, filter: BiquadFilterNode | undefined;
    async function play(context: AudioContext) {
      try {
        const weather = isBuiltInSound(sound);
        let buffer = cached.current?.sound === sound ? cached.current.buffer : undefined;
        if (!buffer) {
          if (weather) buffer = makeWeather(context, sound);
          else {
            const response = await fetch(sound, {signal: controller.signal});
            if (!response.ok) throw new Error('Файл недоступен');
            buffer = await context.decodeAudioData(await response.arrayBuffer());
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
        gain.connect(context.destination);
        const elapsed = startedAt ? Math.max(0, Date.now() - startedAt) / 1000 : 0;
        source.start(0, elapsed % buffer.duration);
        setPlaying(sound);
      } catch {
        if (!controller.signal.aborted) {
          setPlaying('');
          notify('Не удалось воспроизвести звук кампании. Проверьте формат файла.');
        }
      }
    }
    void play(context);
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

  return {ready, muted, playing: ready && !muted && sound !== 'none' && playing === sound, toggle};
}
