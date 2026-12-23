import { useRef, useState } from 'react';
import { Play } from 'lucide-react';

/** The launch video. Nothing but the poster is loaded until someone presses play. */
export function Film() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [started, setStarted] = useState(false);

  const start = () => {
    const video = videoRef.current;
    if (!video) return;
    setStarted(true);
    video.focus();
    // If the browser refuses, its own controls are there to try again.
    video.play().catch(() => {});
  };

  return (
    <section className="film" id="video">
      <h2>VeltriX in 30 seconds</h2>
      <div className="film-frame">
        <video
          ref={videoRef}
          src="/landing/launch.mp4"
          poster="/landing/launch-poster.webp"
          width={1920}
          height={1080}
          preload="none"
          playsInline
          controls={started}
          tabIndex={started ? 0 : -1}
          aria-label="VeltriX launch video: photos are found on forty admission forms, straightened, given a new background, sharpened and printed on less paper"
        />
        {!started && (
          <button type="button" className="film-play" aria-label="Play the launch video, 30 seconds, with sound" onClick={start}>
            <span><Play size={34} fill="currentColor" /></span>
          </button>
        )}
      </div>
    </section>
  );
}
