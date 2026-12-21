import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { findAudioFiles, isAudioFile, parseRange, readTrack, sanitizeLibrary, scanFolders, trackIdFor } from "../electron/library";
import { isSafeHttpUrl, safeHeaders } from "../electron/ipc";

/** A silent mono 8-bit WAV of the given length, so tag/duration reading runs on a real audio file. */
function wav(seconds: number): Buffer {
  const rate = 8000;
  const n = rate * seconds;
  const b = Buffer.alloc(44 + n, 128);
  b.write("RIFF", 0);
  b.writeUInt32LE(36 + n, 4);
  b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate, 28);
  b.writeUInt16LE(1, 32);
  b.writeUInt16LE(8, 34);
  b.write("data", 36);
  b.writeUInt32LE(n, 40);
  return b;
}

let dir: string;
beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sonora-lib-"));
  fs.mkdirSync(path.join(dir, "Album"));
  fs.mkdirSync(path.join(dir, ".hidden"));
  fs.writeFileSync(path.join(dir, "Album", "Some Artist - Some Song.wav"), wav(2));
  fs.writeFileSync(path.join(dir, "plain_name.wav"), wav(1));
  fs.writeFileSync(path.join(dir, ".hidden", "skip.wav"), wav(1));
  fs.writeFileSync(path.join(dir, "notes.txt"), "hello");
  fs.writeFileSync(path.join(dir, "broken.mp3"), "this is not audio");
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("library scan", () => {
  it("recognises audio by extension, case-insensitively", () => {
    expect(isAudioFile("a/b.MP3")).toBe(true);
    expect(isAudioFile("a/b.flac")).toBe(true);
    expect(isAudioFile("a/b.txt")).toBe(false);
    expect(isAudioFile("a/b.wma")).toBe(false);
  });
  it("finds audio files recursively and skips hidden folders and other files", async () => {
    const files = (await findAudioFiles(dir)).map((f) => path.relative(dir, f)).sort();
    expect(files).toEqual([path.join("Album", "Some Artist - Some Song.wav"), "broken.mp3", "plain_name.wav"]);
  });
  it("reads duration, and takes Artist - Title from the file name when there are no tags", async () => {
    const t = await readTrack(path.join(dir, "Album", "Some Artist - Some Song.wav"));
    expect(t?.title).toBe("Some Song");
    expect(t?.artists).toEqual(["Some Artist"]);
    expect(t?.durationMs).toBeGreaterThan(1800);
    expect(t?.durationMs).toBeLessThan(2200);
    const p = await readTrack(path.join(dir, "plain_name.wav"));
    expect(p?.title).toBe("plain name");
    expect(p?.artists).toEqual([]);
  });
  it("leaves out files that are not really audio", async () => {
    expect(await readTrack(path.join(dir, "broken.mp3"))).toBeUndefined();
    const all = await scanFolders([dir]);
    expect(all.map((t) => t.title).sort()).toEqual(["Some Song", "plain name"]);
  });
  it("gives the same id for the same path and different ids for different paths", () => {
    expect(trackIdFor("/x/a.mp3")).toBe(trackIdFor("/x/./a.mp3"));
    expect(trackIdFor("/x/a.mp3")).not.toBe(trackIdFor("/x/b.mp3"));
  });
});

describe("range requests", () => {
  it("parses the common forms", () => {
    expect(parseRange(null, 100)).toBeUndefined();
    expect(parseRange("bytes=0-9", 100)).toEqual({ start: 0, end: 9 });
    expect(parseRange("bytes=90-", 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange("bytes=-10", 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange("bytes=50-500", 100)).toEqual({ start: 50, end: 99 });
  });
  it("rejects bad or unsatisfiable ranges", () => {
    for (const h of ["bytes=", "bytes=-", "bytes=100-", "bytes=9-3", "items=0-1", "bytes=a-b", "bytes=-0"]) expect(parseRange(h, 100)).toBe("invalid");
  });
});

describe("saved library file", () => {
  it("drops malformed entries and non-audio paths, and recomputes ids", () => {
    const lib = sanitizeLibrary({
      folders: ["C:\\Music", 5],
      tracks: [
        { id: "evil", path: "C:\\Music\\a.mp3", title: "A", artists: ["B", 3], durationMs: 1000 },
        { path: "C:\\Windows\\system.ini", title: "x", durationMs: 1000 },
        { path: "C:\\Music\\b.mp3", title: "B", durationMs: -1 },
        null,
      ],
    });
    expect(lib.folders).toEqual(["C:\\Music"]);
    expect(lib.tracks).toHaveLength(1);
    expect(lib.tracks[0]?.id).toBe(trackIdFor("C:\\Music\\a.mp3"));
    expect(lib.tracks[0]?.artists).toEqual(["B"]);
    expect(sanitizeLibrary("nope").tracks).toEqual([]);
  });
});

describe("bridge input checks", () => {
  it("allows only plain https for network requests", () => {
    expect(isSafeHttpUrl("https://lrclib.net/api/get?x=1")).toBe(true);
    expect(isSafeHttpUrl("http://lrclib.net")).toBe(false);
    expect(isSafeHttpUrl("file:///etc/passwd")).toBe(false);
    expect(isSafeHttpUrl("https://user:pw@example.com")).toBe(false);
  });
  it("passes on only a few harmless headers", () => {
    expect(safeHeaders({ "Lrclib-Client": "Sonora", Authorization: "x", cookie: "y", Accept: "application/json" })).toEqual({ "Lrclib-Client": "Sonora", Accept: "application/json" });
    expect(safeHeaders(null)).toEqual({});
  });
});
