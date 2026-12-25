// Big files, fetched ahead of the moment they are needed and kept as bytes until a loader takes
// them. Only the network part happens here: nothing is parsed or sent to the GPU, so a download
// running behind the lobby costs it no frames.
//
//   hold(url)        start the download now (once per url)
//   loadBuffer(url)  the bytes: the held download when there is one, a plain fetch otherwise.
//                    A loader calls this; the bytes are handed over once and not kept.
//   progressOf(urls) how far a set of downloads is, 0..1
//
// A failed download is forgotten, so the loader that asks next tries again.

const held = new Map(); // url -> { promise, loaded, total, done }
const arrived = new Map(); // url -> its length: downloads that finished, taken or not
const listeners = new Set();

function notify() {
  for (const listener of listeners) listener();
}

async function download(url, entry, options) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error(`下载失败：${response.status} ${url}`);
  // The length of the body as it arrives. A compressed transfer reports its packed length, which
  // says nothing about the bytes read here, so it is not used.
  const length = Number(response.headers.get("content-length")) || 0;
  entry.total = response.headers.get("content-encoding") ? 0 : length;
  if (!response.body?.getReader) {
    const buffer = await response.arrayBuffer();
    entry.loaded = buffer.byteLength;
    return buffer;
  }
  const reader = response.body.getReader(), chunks = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    entry.loaded += value.byteLength;
    notify();
  }
  const bytes = new Uint8Array(entry.loaded);
  let at = 0;
  for (const chunk of chunks) { bytes.set(chunk, at); at += chunk.byteLength; }
  return bytes.buffer;
}

export function hold(url, options) {
  let entry = held.get(url);
  if (entry) return entry.promise;
  entry = { promise: null, loaded: 0, total: 0, done: false };
  entry.promise = download(url, entry, options).then(
    (buffer) => { entry.done = true; arrived.set(url, buffer.byteLength); notify(); return buffer; },
    (error) => { if (held.get(url) === entry) held.delete(url); notify(); throw error; },
  );
  entry.promise.catch(() => {}); // the loader that takes it reports the failure
  held.set(url, entry);
  return entry.promise;
}

export async function loadBuffer(url) {
  const entry = held.get(url);
  if (!entry) return download(url, { loaded: 0, total: 0 });
  try {
    return await entry.promise;
  } finally {
    if (held.get(url) === entry) held.delete(url);
  }
}

// One number for a set of downloads. Files weigh by their length when it is known (the server
// gave one, or the file has arrived), and by the average of the known ones otherwise.
export function progressOf(urls) {
  const sizes = urls.map((url) => arrived.get(url) || held.get(url)?.total || 0);
  const known = sizes.filter(Boolean);
  const typical = known.length ? known.reduce((sum, value) => sum + value, 0) / known.length : 1;
  let have = 0, all = 0;
  urls.forEach((url, index) => {
    const weight = sizes[index] || typical, entry = held.get(url);
    all += weight;
    if (arrived.has(url)) have += weight;
    else if (entry?.total) have += Math.min(weight, entry.loaded);
  });
  return all ? have / all : 0;
}

export function hasArrived(url) {
  return arrived.has(url);
}

export function onProgress(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// One after another, quietly: files that may be wanted later (a gun picked up in the field).
export async function holdInTurn(urls) {
  for (const url of urls) {
    try {
      await hold(url, { priority: "low" });
    } catch {
      // asked for again when it is needed
    }
  }
}
