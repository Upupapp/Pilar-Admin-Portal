<?php

namespace Tests\Feature;

use Tests\TestCase;

/**
 * QA sweep 2026-11-18, assignment web-5: Sakuna's Casualties tab, the office
 * and barangay dashboards and their report sheet, the resident's Dashboard,
 * Dokyu and Events pages, and the Papeles document viewer.
 */
class Sweep1118web5Test extends TestCase
{
    private function source(string $path): string
    {
        return file_get_contents(base_path($path));
    }

    /** The text between two markers, so an assertion reads one function, not the whole file. */
    private function between(string $text, string $from, string $to): string
    {
        $start = strpos($text, $from);
        $this->assertNotFalse($start, "marker not found: {$from}");
        $end = strpos($text, $to, $start + strlen($from));
        $this->assertNotFalse($end, "end marker not found: {$to}");

        return substr($text, $start, $end - $start);
    }

    // ------------------------------------------------------------ Casualties

    /** The Incident select had only the newest hundred incidents: last quarter's typhoon could not be chosen. */
    public function test_the_casualty_form_offers_every_incident(): void
    {
        $js = $this->source('resources/js/sakuna-casualties.js');
        $load = $this->between($js, 'async loadIncidents(', 'async startAdd()');

        $this->assertStringContainsString("api.getAll('/admin/sakuna/incidents')", $load, 'every page, not one of 100');
        $this->assertStringNotContainsString('per_page: 100', $load);
        // The incident the link asked for is fetched on its own when the list lacks it.
        $this->assertStringContainsString("api.get('/admin/sakuna/incidents/' + encodeURIComponent(want))", $load);
        $this->assertStringContainsString('if (want && !list.some((i) => i.ref === want)) {', $load);

        $add = $this->between($js, 'async startAdd()', 'startEdit()');
        $this->assertStringContainsString("const want = this.f.incident || '';\n            await this.loadIncidents(want);", $add);
    }

    /** The province's name list: Peña came out as PeÃ±a, quotes broke columns, '=' ran as a formula. */
    public function test_the_casualty_csv_uses_the_safe_writer(): void
    {
        $js = $this->source('resources/js/sakuna-casualties.js');
        $this->assertStringContainsString("import { downloadCsv } from './resident-import';", $js);
        $this->assertStringContainsString("downloadCsv('casualty-list.csv', [keys, ...rows.map((r) => keys.map((k) => r[k]))]);", $js);
        $this->assertStringNotContainsString("this.exportCSV(rows, 'casualty-list.csv')", $js);

        // The writer it uses: a BOM, quotes doubled, a formula opened as text.
        $writer = $this->between($this->source('resources/js/resident-import.js'), 'const csvCell = (v) => {', 'export async function downloadTemplate');
        $this->assertStringContainsString('const safe = /^[=+\-@\t\r]/.test(s) ? "\'" + s : s;', $writer);
        $this->assertStringContainsString('safe.replace(/"/g, \'""\')', $writer);
        $this->assertStringContainsString("const text = '\u{FEFF}' + rows.map((r) => r.map(csvCell).join(',')).join('\\r\\n');", $writer);
    }

    /** A quiet reload with the old filters, answering last, put every category back under 'Dead'. */
    public function test_the_casualty_list_shows_only_the_latest_answer(): void
    {
        $js = $this->source('resources/js/sakuna-casualties.js');
        $load = $this->between($js, 'async load(page = 1, quiet = false) {', 'loadSummary(quiet = false) {');

        $this->assertStringContainsString('const seq = ++this.loadSeq;', $load);
        $this->assertStringContainsString("const res = await api.get('/admin/sakuna/missing', { params });\n                if (seq !== this.loadSeq) return;", $load);
        $this->assertStringContainsString('if (quiet || seq !== this.loadSeq) return;', $load);
        $this->assertStringContainsString('} finally { if (seq === this.loadSeq) this.loading = false; }', $load);

        $summary = $this->between($js, 'loadSummary(quiet = false) {', 'setCategory(c)');
        $this->assertStringContainsString('const seq = ++this.summarySeq;', $summary);
        $this->assertStringContainsString('.then((r) => { if (seq !== this.summarySeq) return;', $summary);

        // And a live reload waits for a load the officer asked for.
        $this->assertStringContainsString('|| this.saving || this.loading });', $js);
    }

    // ------------------------------------------------------------ Dashboards

    /** A live reload during a period change dropped the new answer and, failing, left the old figures. */
    public function test_a_live_reload_waits_for_the_dashboard_load_the_officer_asked_for(): void
    {
        $js = $this->source('resources/js/dashboards.js');
        // The office, the barangay and the area dashboards (18 Nov).
        $this->assertSame(3, substr_count($js, "if (quiet && this.loading) { this.liveAfter = true; return; }\n"));
        $this->assertSame(3, substr_count($js, 'if (this.liveAfter) { this.liveAfter = false; this.load(true); }'));

        foreach (['export function deptDashboard()', 'export function brgyDashboard()', 'export function areaDashboard(area)'] as $board) {
            $part = substr($js, strpos($js, $board));
            $load = $this->between($part, 'async load(quiet = false) {', 'catch (e) {');
            // The guard comes before the sequence moves on, or it would still drop the visible answer.
            $this->assertLessThan(strpos($load, 'const mine = ++this.seq;'), strpos($load, 'if (quiet && this.loading)'), $board);
            $this->assertStringContainsString('liveAfter: false,', $part);
        }
    }

    /** A slower earlier report arriving last replaced the one asked for; Print then sent the wrong key. */
    public function test_the_report_sheet_shows_only_the_latest_report(): void
    {
        $js = $this->source('resources/js/dashboards.js');
        $show = $this->between($js, 'async show(detail) {', 'query() {');

        $this->assertStringStartsWith("async show(detail) {\n            const mine = ++this.seq;", $show);
        $this->assertStringContainsString("{ params: this.query() });\n                if (mine !== this.seq) return;\n                this.report = res.data;", $show);
        $this->assertStringContainsString("} catch (e) {\n                if (mine !== this.seq) return;", $show);
        $this->assertStringContainsString("} finally {\n                if (mine === this.seq) {\n                    this.loading = false;", $show);
    }

    // ------------------------------------------------------------ Papeles

    /** The resident window's focus trap sent focus back to the eye button: no reason could be typed. */
    public function test_the_papeles_viewer_has_its_own_focus_trap(): void
    {
        $page = $this->source('resources/views/admin/papeles.blade.php');
        $overlay = $this->between($page, 'data-modal-overlay x-show="previewDoc"', 'role="dialog" aria-modal="true"');
        $this->assertStringContainsString('x-trap="!!previewDoc"', $overlay);
        // The viewer is outside the resident window, which is why it needs one.
        $this->assertGreaterThan(strpos($page, '</x-ui.modal>'), strpos($page, 'data-modal-overlay x-show="previewDoc"'));
        $this->assertStringContainsString('x-trap="open"', $this->source('resources/views/components/ui/modal.blade.php'));
        $this->assertGreaterThan(strpos($page, 'x-trap="!!previewDoc"'), strpos($page, 'id="papeles-return-reason"'));
        $this->assertGreaterThan(strpos($page, 'x-trap="!!previewDoc"'), strpos($page, 'id="papeles-archive-reason"'));
    }
}
