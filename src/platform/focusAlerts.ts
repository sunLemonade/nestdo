import { isTauri } from '@tauri-apps/api/core';
import {
  isPermissionGranted,
  requestPermission,
  sendNotification,
} from '@tauri-apps/plugin-notification';

let audioContext: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (audioContext !== null) {
    return audioContext;
  }
  if (typeof window === 'undefined') {
    return null;
  }
  const AudioContextCtor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (AudioContextCtor === undefined) {
    return null;
  }
  try {
    audioContext = new AudioContextCtor();
  } catch (error) {
    console.error('创建提示音上下文失败', error);
    return null;
  }
  return audioContext;
}

/** Returns whether system notifications may be sent, requesting permission if needed. */
async function ensureNotificationPermission(): Promise<boolean> {
  if (await isPermissionGranted()) {
    return true;
  }
  return (await requestPermission()) === 'granted';
}

/**
 * 在用户点击开始时预热提示音与通知权限，
 * 以便倒计时归零时即使不在专注界面也能立即提醒。
 */
export function primeFocusAlerts(): void {
  const context = getAudioContext();
  if (context !== null && context.state === 'suspended') {
    void context.resume().catch((error: unknown) => {
      console.error('恢复提示音上下文失败', error);
    });
  }
  if (isTauri()) {
    void ensureNotificationPermission().catch((error: unknown) => {
      console.error('请求系统通知权限失败', error);
    });
  }
}

function scheduleChime(context: AudioContext): void {
  const startAt = context.currentTime + 0.02;
  const notes = [
    { frequency: 880, offset: 0, duration: 0.22 },
    { frequency: 1174.66, offset: 0.24, duration: 0.22 },
    { frequency: 880, offset: 0.48, duration: 0.22 },
    { frequency: 1174.66, offset: 0.72, duration: 0.36 },
  ];
  for (const note of notes) {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const noteStart = startAt + note.offset;
    oscillator.type = 'sine';
    oscillator.frequency.value = note.frequency;
    gain.gain.setValueAtTime(0.0001, noteStart);
    gain.gain.exponentialRampToValueAtTime(0.18, noteStart + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, noteStart + note.duration);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(noteStart);
    oscillator.stop(noteStart + note.duration + 0.02);
  }
}

/** 播放倒计时归零的简短提示音。 */
export function playFocusFinishedSound(): void {
  const context = getAudioContext();
  if (context === null) {
    return;
  }
  if (context.state === 'suspended') {
    context
      .resume()
      .then(() => scheduleChime(context))
      .catch((error: unknown) => {
        console.error('播放提示音失败', error);
      });
    return;
  }
  scheduleChime(context);
}

async function sendFocusFinishedNotification(todoText: string): Promise<void> {
  const title = '专注时间到';
  const body =
    todoText.length > 0
      ? `「${todoText}」的专注计时已结束，是否完成由你决定。`
      : '专注计时已结束，是否完成由你决定。';
  if (!isTauri()) {
    // 浏览器预览模式没有桌面通知插件，仅在控制台留下记录。
    console.info(`${title}：${body}`);
    return;
  }
  try {
    if (await ensureNotificationPermission()) {
      sendNotification({ title, body });
    }
  } catch (error) {
    console.error('发送系统通知失败', error);
  }
}

/** 倒计时归零：播放提示音并发送系统通知（不改动待办完成状态）。 */
export function announceFocusFinished(todoText: string): void {
  playFocusFinishedSound();
  void sendFocusFinishedNotification(todoText);
}
