// Stands in for YouTube's player API. window.__errors = { id: code } fails a video; __noSound blocks autoplay with sound.
export const FAKE_YT = `window.__yt = [];
window.YT = { Player: class {
  constructor(frame, { events }) { this.frame = frame; this.e = events; this.state = -1; this.muted = false;
    this.id = new URL(frame.src).pathname.split("/").pop(); window.__yt.push(this); setTimeout(() => { events.onReady?.({ target: this }); this.start(); }); }
  start() { const code = window.__errors?.[this.id]; if (code) return this.e.onError?.({ data: code }); this.playVideo(); }
  set(s) { this.state = s; this.e.onStateChange?.({ data: s }); }
  playVideo() { if (!window.__errors?.[this.id] && (!window.__noSound || this.muted)) this.set(1); }
  pauseVideo() { this.set(2); } stopVideo() { this.state = -1; }
  mute() { this.muted = true; } unMute() { this.muted = false; } isMuted() { return this.muted; }
  loadVideoById({ videoId }) { this.id = videoId; this.state = -1; setTimeout(() => this.start()); }
  getPlayerState() { return this.state; } getVideoData() { return { video_id: this.id }; }
  getDuration() { return 400; } getCurrentTime() { return 1; } destroy() { this.frame.remove(); }
} };
window.onYouTubeIframeAPIReady();`;
