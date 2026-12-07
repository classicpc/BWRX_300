import { useState } from 'react';
import { Download, RotateCcw, Share2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { clock } from './scenarios';

// Minimal summary data collected at the end of a run and shown in the debrief dialog.
export interface DebriefData {
  title: string; grade: string; success: boolean; score: number; accuracy: number;
  elapsed: number; events: number; takeaway: string;
  timeline: { t: number; msg: string }[];
}

type DebriefProps = {
  data: DebriefData;
  onReplay: () => void;
};

export function Debrief({ data, onReplay }: Readonly<DebriefProps>) {
  const [notice, setNotice] = useState('');

  // Build a simple shareable PNG summary directly in the browser.
  // This avoids any server step and keeps export available on static hosting too.
  async function saveSummary(share: boolean) {
    const canvas = document.createElement('canvas'); canvas.width = 1200; canvas.height = 700;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const css = getComputedStyle(document.querySelector('.museum') || document.documentElement);
    const color = (name: string) => css.getPropertyValue(`--museum-${name}`).trim();
    ctx.fillStyle = color('paper'); ctx.fillRect(0, 0, 1200, 700);
    ctx.fillStyle = color('teal'); ctx.fillRect(0, 0, 12, 700);
    ctx.font = '600 28px Barlow'; ctx.fillText('BWRX-300 / OPERATOR DEBRIEF', 70, 85);
    ctx.fillStyle = color('ink'); ctx.font = '600 72px "Barlow Condensed"'; ctx.fillText(data.title, 70, 190);
    ctx.fillStyle = color('teal'); ctx.font = '600 100px "Barlow Condensed"'; ctx.fillText(`Grade ${data.grade}`, 70, 315);
    ctx.fillStyle = color('ink'); ctx.font = '500 28px "IBM Plex Mono"';
    ctx.fillText(`${data.score} points   /   ${clock(data.elapsed)}   /   ${data.events} events`, 70, 390);
    ctx.fillStyle = color('dim'); ctx.font = '24px Barlow';
    const words = data.takeaway.split(' '); let line = '', y = 475;
    for (const word of words) {
      if (ctx.measureText(`${line} ${word}`).width > 1040) { ctx.fillText(line, 70, y); line = word; y += 34; }
      else line = `${line} ${word}`.trim();
    }
    ctx.fillText(line, 70, y);
    ctx.font = '18px Barlow'; ctx.fillText('Educational simulator · not an operational qualification', 70, 640);
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob) return;
    const file = new File([blob], 'BWRX-300-operator-summary.png', { type: 'image/png' });
    if (share && navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], title: 'My BWRX-300 shift' }); setNotice('Summary shared.'); }
      catch { setNotice('Sharing was cancelled. You can still download the summary.'); }
    } else {
      const url = URL.createObjectURL(blob); const link = document.createElement('a');
      link.href = url; link.download = file.name; link.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice('Your summary was downloaded.');
    }
  }
  return <>
    <div className="debrief-grade"><div><p className="exhibit-eyebrow">Operator grade</p><p>{data.success ? 'Plant stayed in a safe condition.' : 'Review the run and try again.'}</p></div><strong>{data.grade}</strong></div>
    <div className="debrief-stats"><div><b>{data.score}</b><span>Points</span></div><div><b>{clock(data.elapsed)}</b><span>Simulated time</span></div><div><b>{data.accuracy}%</b><span>Target accuracy</span></div></div>
    <p className="text-muted-foreground leading-relaxed">{data.takeaway}</p>
    <h3 className="mt-5 mb-2 font-semibold">Your decision timeline</h3>
    <ol className="decision-timeline">{data.timeline.map((event, index) => <li key={`${event.t}-${index}`}><time>{clock(event.t)}</time><span>{event.msg}</span></li>)}</ol>
    <div className="dialog-actions"><Button onClick={onReplay}><RotateCcw /> Another shift</Button><Button variant="outline" onClick={() => void saveSummary(false)}><Download /> Summary</Button><Button variant="ghost" onClick={() => void saveSummary(true)} aria-label="Share operator summary" title="Share operator summary"><Share2 /></Button></div>
    {notice && <p className="mt-3 text-sm text-muted-foreground" role="status">{notice}</p>}
  </>;
}