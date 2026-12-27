// One decoder for both the login background and the unobstructed replay.
// The boot gate waits only for the poster. Playback never gates the login form.
export function createTitleFilm(menu, audio, settings) {
  const base = (import.meta.env?.BASE_URL || "./") + "ui/seventh-echo";
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const toggle = menu.querySelector(".mx-film-toggle");
  const watch = menu.querySelector(".mx-film-watch");
  const screen = document.createElement("div");
  const video = document.createElement("video");
  const poster = new Image();
  screen.className = "ax-film";
  screen.setAttribute("aria-hidden", "true");
  screen.append(poster, video);
  menu.prepend(screen);
  poster.alt = "";
  video.muted = true;
  video.loop = true;
  video.playsInline = true;
  video.disablePictureInPicture = true;
  video.hidden = true;
  const ready = new Promise((resolve) => {
    poster.onload = poster.onerror = () => resolve();
  });
  poster.src = base + ".jpg";
  let visible = false,
    holding = false,
    paused = motion.matches,
    failed = false;
  let skip = null;

  function cinema(on) {
    menu.classList.toggle("watch-film", on);
    // Only a deliberate replay takes over the soundtrack. Keep the user's
    // volume and let the game's title stems continue silently in sync.
    const wasWatching = !video.loop;
    if (audio?.ctx && on !== wasWatching) {
      video.volume = settings.volume;
      video.muted = !on || settings.volume === 0;
      audio.setVolume(on ? 0 : settings.volume);
    }
    video.loop = !on;
    watch.textContent = on ? "返回登录  ×" : "第七回声  ↗";
    watch.setAttribute("aria-pressed", String(on));
    if (on) {
      video.currentTime = 0;
      watch.focus({ preventScroll: true });
    }
    sync();
  }

  function sync() {
    const watching = !video.loop;
    toggle.textContent = paused ? "播放" : "暂停";
    if (!visible || failed || document.hidden || (paused && !watching)) {
      video.pause();
      if (motion.matches && paused && !watching) video.hidden = true;
      return;
    }
    if (!video.src) video.src = base + ".mp4";
    if (holding) return;
    video.play().catch((error) => {
      if (failed || error.name === "AbortError") return;
      paused = true;
      cinema(false);
    });
  }
  video.onplaying = () => {
    video.hidden = false;
  };
  video.onended = () => cinema(false);
  video.onerror = () => {
    failed = true;
    video.hidden = watch.hidden = toggle.hidden = true;
    cinema(false);
  };
  watch.onclick = () => cinema(video.loop);
  toggle.onclick = () => {
    paused = !paused;
    sync();
  };
  menu.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !video.loop) {
      event.stopPropagation();
      event.preventDefault();
      cinema(false);
    }
  });
  document.addEventListener("visibilitychange", sync);
  motion.addEventListener("change", () => {
    paused = motion.matches;
    cinema(false);
    if (paused) skip?.();
  });

  return {
    ready,
    show() {
      visible = true;
      sync();
    },
    hide() {
      visible = false;
      cinema(false);
      skip?.();
    },
    prime() {
      holding = true;
      video.pause();
      if (video.src) video.currentTime = 0;
    },
    play(onTitle) {
      holding = false;
      sync();
      return new Promise((resolve) => {
        let revealed = false;
        const reveal = () => {
          if (!revealed) onTitle?.();
          revealed = true;
        };
        const title = setTimeout(reveal, 2000);
        const settle = setTimeout(() => skip?.(), 3000);
        skip = () => {
          clearTimeout(title);
          clearTimeout(settle);
          skip = null;
          reveal();
          resolve();
        };
        if (document.hidden || !visible || paused || failed) skip();
      });
    },
    skip() {
      skip?.();
    },
  };
}
