import { useMemo } from "react";
import type { PrintItem, OutputSettings } from "../types";
import { journalPaper, sheetCount } from "../lib/journalPaper";
import { orientedSize } from "../lib/geometry";
import { labelsLandOnPhotos } from "../lib/printItems";
import { assessCrop, AMBER_DPI } from "../lib/quality";
import { StudioDialog } from "./StudioDialog";
import { Icon } from "./Icon";

type Props = {
  items: PrintItem[];
  sizes: Map<string, { w_px: number; h_px: number }>;
  sheets: number;
  settings: OutputSettings;
  busy: { label: string; done: number; total: number } | null;
  changed: boolean;
  canPrint: boolean;
  checked: boolean;
  onChecked: (value: boolean) => void;
  onCheck: () => void;
  onClose: () => void;
  onGenerate: () => void;
};

// Count actual prints, including copies, after rotating and cropping each placement.
export function PrintCheck({ items, sizes, sheets, settings, busy, changed, canPrint,
  checked, onChecked, onCheck, onClose, onGenerate }: Props) {
  const soft = useMemo(() => items.reduce((count, item) => {
    const size = sizes.get(item.assetId);
    if (!size) return count;
    const { w: iw, h: ih } = orientedSize(size.w_px, size.h_px, item.rotation);
    const { w_mm, h_mm, crop, straighten_deg } = item;
    const quality = assessCrop(crop, { iw, ih, aspect: w_mm / h_mm, straighten_deg }, w_mm, h_mm);
    return count + (quality.band === "red" ? item.copies : 0);
  }, 0), [items, sizes]);
  const prints = items.reduce((n, item) => n + item.copies, 0);
  const onPhoto = labelsLandOnPhotos(settings);
  const paper = journalPaper(settings.paperSize);
  return (
    <StudioDialog title={busy ? "Preparing your PDF" : "Before you print"} onClose={onClose}>
      {busy ? (
        <div className="print-check">
          <p role="status">{busy.label}</p>
          <progress value={busy.done} max={busy.total} aria-label="Preparing your PDF" />
          <button onClick={onClose}>Cancel export</button>
        </div>
      ) : (
        <div className="print-check">
          <div className="report">
            <strong>{prints} {prints === 1 ? "print" : "prints"} · {sheetCount(sheets, paper.id)}</strong>
            {paper.id === "a4" ? (
              <p>Print at Actual size (100%). Keep the layout plan on screen to save photo paper.</p>
            ) : (
              <p>Choose {paper.label} paper and Actual size (100%). Turn off borderless enlargement.
                This PDF contains only photo sheets. Measure the 100 mm rule on the first sheet before printing the rest.</p>
            )}
          </div>
          {changed && <p className="warn">The layout or print settings have changed. Use this new PDF for the cut guide.</p>}
          {soft > 0 && <p className="warn">{soft} {soft === 1 ? "print is" : "prints are"} below {AMBER_DPI} dpi and may look soft.</p>}
          {onPhoto && <p className="warn">Photo numbers will print on the images. Turn off P-ID labels or use a 3 mm gap to keep the photos clear.</p>}
          {!settings.cropMarks && <p className="warn">Cut marks are off. The pink lines in the guide won’t print.</p>}
          {!settings.shapeGuides && items.some((i) => i.shape !== "rect") &&
            <p className="warn">Curved guides are off. Follow the shapes on screen.</p>}
          <button className="ghost" onClick={onCheck}><Icon name="printer" /> Check your printer{paper.id !== "a4" && " on A4"}</button>
          <label className="check">
            <input type="checkbox" checked={checked} onChange={(e) => onChecked(e.target.checked)} />
            I measured the 100 mm rule on {paper.id === "a4" ? "plain" : paper.label} paper.
          </label>
          <div className="row wrap">
            <button onClick={onClose}>Back</button>
            <button className="primary grow" disabled={!canPrint} onClick={onGenerate}>
              <Icon name="download" /> Download PDF
            </button>
          </div>
        </div>
      )}
    </StudioDialog>
  );
}
