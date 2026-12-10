// Boot loader: progress bar, ring, percentage readout and a short step log.
var bootElement = document.getElementById("boot");

var bootMessage = document.getElementById("boot-msg");

var bootProgress = document.getElementById("boot-fill");

var bootPercent = document.getElementById("boot-pct");

var bootArc = document.getElementById("boot-arc");

var bootLog = document.getElementById("boot-log");

var yieldToBrowser = () => new Promise((i) => setTimeout(i, 0));

var lastMessage = "";

async function setBootProgress(i, e) {
  let percent = Math.round(Math.min(1, Math.max(0, e)) * 100);
  if (bootMessage) bootMessage.textContent = i;
  if (bootProgress) bootProgress.style.width = percent + "%";
  if (bootPercent) bootPercent.textContent = String(percent).padStart(2, "0");
  if (bootArc) bootArc.style.strokeDashoffset = String(100 - percent);
  if (bootLog && i !== lastMessage) {
    // Finished steps scroll up as a three-line log above the bar.
    if (lastMessage) {
      let line = document.createElement("li");
      line.textContent = lastMessage;
      bootLog.appendChild(line);
      while (bootLog.children.length > 3) bootLog.firstChild.remove();
    }
    lastMessage = i;
  }
  await yieldToBrowser();
}

export {
  bootElement,
  setBootProgress,
  bootMessage,
  bootProgress,
  yieldToBrowser,
};
