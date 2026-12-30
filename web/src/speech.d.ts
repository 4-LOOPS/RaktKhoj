// The parts of the browser's speech recognition that we use. TypeScript does not include them.
interface SpeechListener {
  lang: string;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
interface Window {
  SpeechRecognition?: new () => SpeechListener;
  webkitSpeechRecognition?: new () => SpeechListener;
}
