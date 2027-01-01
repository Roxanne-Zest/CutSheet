import { useState } from "react";
import { templateById } from "../data/templates";
import { APP_NAME } from "../lib/app";
import { defaultPackOptions, pack } from "../lib/packer";
import { Icon } from "./Icon";
import "./launchPage.css";

type LaunchTarget = "journal" | "sample" | "card" | "sizer" | "cutpath" | "licence";
type LaunchProps = { onOpen: (target: LaunchTarget) => void };

const [first, ...rest] = APP_NAME.split(" ");
const photo = (n: number) => `/studio/amalfi-${n}.jpg`;

/** Use the journal's template dimensions and actual packing algorithm. No
 * need to open the customer's saved work or decode their photos for a demo. */
const prints = ["std-hero", "std-filmstrip-4", "std-6-grid", "std-hero"]
  .flatMap((id) => templateById(id)!.slots)
  .map(({ w_mm, h_mm }, i) => ({ w_mm, h_mm, itemId: String(i + 1), copy: 1 }));

function PaperDemo() {
  const [rotate, setRotate] = useState(false);
  const options = defaultPackOptions(0, rotate, "a4");
  const { placements, sheets } = pack(prints, options);
  const turned = placements.filter((p) => p.rotated).length;
  return (
    <section className="lr-demo lr-width" aria-labelledby="lr-demo-title">
      <div>
        <p className="lr-label">The Amalfi Coast sample</p>
        <h2 id="lr-demo-title">A whole second sheet for <em>one photo?</em></h2>
        <p>These 12 photos belong on four journal pages. Try turning the prints on the paper.
          The size of each photo and its place in the journal stay the same.</p>
        <label className="lr-switch">
          <input type="checkbox" checked={rotate} onChange={(e) => setRotate(e.target.checked)} />
          Rotate to fit
        </label>
        <p className="lr-result" aria-live="polite" aria-atomic="true">
          {sheets} A4 {sheets === 1 ? "sheet" : "sheets"} · {turned} photos turned
        </p>
        <small>Trimmer mode with a 0 mm gap and bleed off. Using scissors? The 3 mm gap takes two sheets for this trip.</small>
      </div>
      <div className="lr-paper" aria-hidden="true">
        {Array.from({ length: sheets }, (_, i) => (
          <svg key={i} viewBox={`0 0 ${options.sheetW_mm} ${options.sheetH_mm}`}>
            {placements.filter((p) => p.sheet === i + 1).map((p) => {
              const { w_mm, h_mm } = prints[Number(p.itemId) - 1];
              return (
                <image key={p.itemId} href={photo(Number(p.itemId))}
                  width={w_mm} height={h_mm} preserveAspectRatio="xMidYMid slice"
                  transform={`translate(${p.x_mm + (p.rotated ? h_mm : 0)} ${p.y_mm}) rotate(${p.rotated ? 90 : 0})`} />
              );
            })}
          </svg>
        ))}
      </div>
    </section>
  );
}

export function LaunchPage({ onOpen }: LaunchProps) {
  return (
    <div className="lr-welcome">
      <header className="lr-head lr-width">
        <div className="lr-mark">
          <img src="/favicon.svg" width="44" height="44" alt="" />
          <span>{first} <em>{rest.join(" ")}</em></span>
        </div>
        <button type="button" onClick={() => onOpen("journal")}>Open journal <Icon name="next" /></button>
      </header>
      <main>
        <div className="lr-banner">
          <div className="lr-hero lr-width">
            <div>
              <p className="lr-label">A print studio for journallers</p>
              <h1>Make every<br />sheet <em>count.</em></h1>
              <p>Give your favourite photos a place on the page. Leave room for the story.
                See how they fit on your paper, then follow the cuts, strip by strip.</p>
              <div className="lr-links">
                <button className="primary" type="button" onClick={() => onOpen("sample")}>
                  Try the free sample <Icon name="next" />
                </button>
                <button type="button" onClick={() => onOpen("card")}><Icon name="printer" /> Check my printer</button>
              </div>
              <small>Use your browser. No account needed. Your photos stay on your device.</small>
            </div>
            <div className="lr-book" role="img" aria-label="A travel journal with a large photo of Positano, room for notes and four smaller photos on the facing page.">
              <div>
                <img className="lr-cover" src={photo(1)} alt="" />
                <div className="lr-note">Amalfi Coast</div>
                <div className="lr-lines" />
                <img className="lr-sticker" src="/studio/lemon.svg" alt="" />
              </div>
              <div className="lr-strip">
                {[2, 3, 4, 5].map((id) => <img key={id} src={photo(id)} alt="" />)}
              </div>
            </div>
          </div>
        </div>
        <PaperDemo />
        <div className="lr-extra">
          <div className="lr-width lr-columns">
            <section aria-labelledby="lr-tools">
              <p className="lr-label">For sticker makers</p>
              <h2 id="lr-tools">Got a sheet of <em>stickers?</em></h2>
              <p>Fit a circle to your favourite punch, or give a wobbly sticker border a tidy edge for your cutting machine.</p>
              <div className="lr-links">
                <button type="button" onClick={() => onOpen("sizer")}><Icon name="ruler2" /> Sheet sizer</button>
                <button type="button" onClick={() => onOpen("cutpath")}><Icon name="cut" /> Cut path</button>
              </div>
            </section>
            <section className="lr-price" aria-labelledby="lr-offer">
              <p className="lr-label">Planned launch price</p>
              <h2 id="lr-offer">£19 once <span>including UK VAT</span></h2>
              <p>One licence for personal exports from Journal, Sheet sizer and Cut path.
                Three browser activations. No subscription.</p>
              <small>Free during testing. Sales haven’t opened yet. Journals stay in the browser where you saved them and don’t sync between devices.</small>
              <button type="button" onClick={() => onOpen("licence")}><Icon name="lock" /> Preview the unlock</button>
            </section>
          </div>
        </div>
        <section className="lr-help lr-width" aria-labelledby="lr-help-title">
          <h2 id="lr-help-title">Before you <em>print</em></h2>
          <details>
            <summary>Can I check the size before I use photo paper?</summary>
            <p>Print the free reference card on plain A4 at Actual size (100%). Measure the 100 mm line with a ruler.
              If it’s off, turn off Fit to page and borderless enlargement, then try again.</p>
          </details>
          <details>
            <summary>How do I move a journal to another browser?</summary>
            <p>Open the journal name, choose <strong>Back up journal</strong> and keep the file private.
              In the other browser, open the journal name and choose <strong>Restore backup</strong>, then
              <strong> Restore as a copy</strong>. Check the pages before clearing anything. The file includes
              photos on the pages and your latest import. Other unused photos stay in the original tray.</p>
          </details>
          <details>
            <summary>What will a licence cover?</summary>
            <p>One purchase will unlock personal exports in up to three browser profiles. Each profile counts
              separately, even on the same computer. You’ll need an internet connection for the licence check
              when exporting. You can release a browser before switching devices, or use your purchase email
              to manage activations in the customer portal.</p>
            <p>The reference card, sample projects and journal backups will stay free. A licence can’t recover
              your photos. Keep a backup of each journal.</p>
          </details>
        </section>
      </main>
      <footer className="lr-width">Roxwell Consulting Ltd trading as {APP_NAME}</footer>
    </div>
  );
}
