// One-off edit: replace column 3 of the control room markup with just the dials + event log.
// Usage: node scripts/rewrite-column3.mjs
import { readFileSync, writeFileSync } from "node:fs";

const file = new URL("../src/legacy/control.html", import.meta.url);
const html = readFileSync(file, "utf8");

const start = html.indexOf("      <!-- Column 3:");
const end = html.indexOf("      </section>\n    </main>");
if (start < 0 || end < 0) throw new Error("Couldn't find column 3 in control.html");

const column3 = `      <!-- Column 3: The four main dials, with the event log underneath -->
      <section class="col-systems">
        <!-- 4 Precision Gauges (2x2) -->
        <div class="dials-grid">
          <div class="dial" id="dP"></div>
          <div class="dial" id="dE"></div>
          <div class="dial" id="dPr"></div>
          <div class="dial" id="dL"></div>
        </div>

        <!-- The Plant Systems tab is gone from the page, but ui.js still builds its controls
             into #mini and #groups on startup and would crash if they were missing. They live
             here, hidden, purely so the simulator keeps running. -->
        <div class="systems-mount" hidden aria-hidden="true">
          <div class="mini-grid" id="mini"></div>
          <div class="groups-container" id="groups"></div>
        </div>

        <!-- Event log and rotating fact. This used to be one of four tabs; it's the only one left. -->
        <div class="systems-panel">
          <div class="panel-title">Event log</div>
          <div class="tab-content" id="tabPaneLog">
            <div class="log-wrap" id="log"></div>
            <div class="fact-box">
              <span class="lab fact-lab">Nuclear engineering fact</span>
              <div id="fact"></div>
            </div>
          </div>
        </div>
`;

writeFileSync(file, html.slice(0, start) + column3 + html.slice(end));
console.log("column 3 rewritten");
