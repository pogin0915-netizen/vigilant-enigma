import { engine, usePlayback } from "./player";
import { navStore } from "./nav";
import { fmtTime, Icon } from "./ui";

export function QueuePanel() {
  const pb = usePlayback();
  const items = pb.queue.items;
  return (
    <aside className="queue" aria-label="Queue">
      <header>
        <h2>Queue</h2>
        <span className="spacer" />
        <button type="button" className="btn small ghost" disabled={items.length < 2} onClick={() => engine.clearUpcoming()}>Clear upcoming</button>
        <button type="button" className="btn small ghost" disabled={items.length === 0} onClick={() => engine.clearQueue()}>Clear all</button>
        <button type="button" className="icon sm" aria-label="Close the queue" onClick={() => navStore.set({ queueOpen: false })}><Icon name="close" /></button>
      </header>
      {pb.queue.shuffle ? <p className="note">Shuffle is on: songs play in a different order than listed. The current one is highlighted.</p> : null}
      {items.length === 0 ? <div className="empty"><p>The queue is empty. Right-click a song and choose Add to queue.</p></div> : null}
      <ol>
        {items.map((t, i) => (
          <li key={`${t.id}-${i}`} className={i === pb.queue.currentIndex ? "current" : ""}>
            <button type="button" className="q-main" onClick={() => void engine.jumpTo(i)} title="Play this one">
              <strong>{t.title}</strong>
              <small>{t.artists.join(", ")}</small>
            </button>
            <span className="t-dim">{fmtTime(t.durationMs)}</span>
            <button type="button" className="icon sm" aria-label="Move up" disabled={i === 0} onClick={() => engine.moveInQueue(i, i - 1)}><Icon name="up" /></button>
            <button type="button" className="icon sm" aria-label="Move down" disabled={i === items.length - 1} onClick={() => engine.moveInQueue(i, i + 1)}><Icon name="down" /></button>
            <button type="button" className="icon sm" aria-label="Remove from the queue" onClick={() => void engine.removeFromQueue(i)}><Icon name="close" /></button>
          </li>
        ))}
      </ol>
    </aside>
  );
}
