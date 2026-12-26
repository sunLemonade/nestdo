import { isTauri } from '@tauri-apps/api/core';
import {
  isPermissionGranted,
  requestPermission,
  sendNotification,
} from '@tauri-apps/plugin-notification';
import { messages, type Language } from '../i18n/messages';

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
    console.error('Failed to create the chime audio context', error);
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
 * Warms up the chime audio context and notification permission on user action so
 * reminders and countdown ends can alert even when the focus view is closed.
 */
export function primeFocusAlerts(): void {
  const context = getAudioContext();
  if (context !== null && context.state === 'suspended') {
    void context.resume().catch((error: unknown) => {
      console.error('Failed to resume the chime audio context', error);
    });
  }
  if (isTauri()) {
    void ensureNotificationPermission().catch((error: unknown) => {
      console.error('Failed to request notification permission', error);
    });
  } else if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
    void Notification.requestPermission().catch(() => undefined);
  }
}

interface ChimeNote {
  frequency: number;
  offset: number;
  duration: number;
}

function scheduleNotes(context: AudioContext, notes: readonly ChimeNote[]): void {
  const startAt = context.currentTime + 0.02;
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

const FOCUS_CHIME: readonly ChimeNote[] = [
  { frequency: 880, offset: 0, duration: 0.22 },
  { frequency: 1174.66, offset: 0.24, duration: 0.22 },
  { frequency: 880, offset: 0.48, duration: 0.22 },
  { frequency: 1174.66, offset: 0.72, duration: 0.36 },
];

const REMINDER_CHIME: readonly ChimeNote[] = [
  { frequency: 659.25, offset: 0, duration: 0.18 },
  { frequency: 783.99, offset: 0.2, duration: 0.3 },
];

function playChime(notes: readonly ChimeNote[]): void {
  const context = getAudioContext();
  if (context === null) {
    return;
  }
  if (context.state === 'suspended') {
    context
      .resume()
      .then(() => scheduleNotes(context, notes))
      .catch((error: unknown) => {
        console.error('Failed to play the chime', error);
      });
    return;
  }
  scheduleNotes(context, notes);
}

/** Plays the short countdown-finished chime. */
export function playFocusFinishedSound(): void {
  playChime(FOCUS_CHIME);
}

/** Plays the reminder chime. */
export function playReminderSound(): void {
  playChime(REMINDER_CHIME);
}

async function sendSystemNotification(title: string, body: string): Promise<void> {
  if (!isTauri()) {
    if (typeof Notification !== 'undefined') {
      try {
        if (Notification.permission === 'granted') {
          new Notification(title, { body });
        } else if (Notification.permission === 'default') {
          const permission = await Notification.requestPermission();
          if (permission === 'granted') {
            new Notification(title, { body });
          }
        }
      } catch {
        // Browser notifications are best-effort in the web demo.
      }
    }
    return;
  }
  try {
    if (await ensureNotificationPermission()) {
      sendNotification({ title, body });
    }
  } catch (error) {
    console.error('Failed to send a system notification', error);
  }
}

/** 倒计时归零：播放提示音并发送系统通知（不改动待办完成状态）。 */
export function announceFocusFinished(todoText: string, lang: Language): void {
  const m = messages[lang];
  playFocusFinishedSound();
  const body =
    todoText.length > 0
      ? m['focus.notificationBody'].replace('{text}', todoText)
      : m['focus.notificationBodyNoText'];
  void sendSystemNotification(m['focus.notificationTitle'], body);
}

/** 待办提醒到点：播放提示音并发送系统通知。 */
export function announceReminder(todoText: string, lang: Language): void {
  const m = messages[lang];
  playReminderSound();
  const body =
    todoText.length > 0
      ? m['reminder.notificationBody'].replace('{text}', todoText)
      : m['reminder.notificationBodyNoText'];
  void sendSystemNotification(m['reminder.notificationTitle'], body);
}
