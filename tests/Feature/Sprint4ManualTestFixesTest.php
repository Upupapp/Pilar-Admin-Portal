<?php

namespace Tests\Feature;

use Tests\TestCase;

/**
 * Sprint 4: the Sakuna, resident-site and Events fixes from the owner's
 * manual test (2026-11-06). Each test pins the cause that was traced, so it
 * cannot quietly return.
 */
class Sprint4ManualTestFixesTest extends TestCase
{
    private function source(string $path): string
    {
        return str_replace("\r\n", "\n", file_get_contents(base_path($path)));
    }

    // ------------------------------------- 1. one Resolve and close on an incident

    public function test_an_incident_is_resolved_and_closed_in_one_confirmed_step(): void
    {
        $page = $this->source('resources/views/admin/sakuna.blade.php');
        $modal = $this->source('resources/views/admin/partials/sakuna/_incident-detail-modal.blade.php');

        // Offered in place of Mark resolved when the role may also close.
        $this->assertStringContainsString("resolve_close: 'Resolve and close'", $page);
        $this->assertStringContainsString("const both = verbs.includes('resolve') && this.can('sakuna_incidents', 'close');", $page);
        $this->assertStringContainsString(".map(v => (v === 'resolve' && both ? 'resolve_close' : v));", $page);
        // One confirmation, then resolve and close in sequence; a failed close says it stays Resolved.
        // Not valid (2026-11-13) asks first too, for its reason.
        $this->assertStringContainsString("if (['resolve', 'resolve_close', 'close', 'reject'].includes(verb)) { if (verb === 'reject') this.incidentRejectReason = ''; this.incidentConfirmVerb = verb; return; }", $page);
        $this->assertStringContainsString("if (!(await this.actIncidentVerb(inc, 'resolve', {}, { quiet: true }))) return;", $page);
        $this->assertStringContainsString('is marked resolved, but it could not be closed. It stays Resolved', $page);
        $this->assertStringContainsString('return true;', $page);
        // Close alone remains only where the server offers it: an incident already Completed.
        $this->assertStringContainsString("return ['validate', 'dispatch', 'resolve', 'close']\n                .filter(v => verbs.includes(v))", $page);
        $this->assertStringContainsString("resolve_close: 'Resolve and close ' + selectedIncident?.ref", $modal);
        // The window's × no longer reads like the incident's Close.
        $this->assertStringContainsString('aria-label="Close" title="Close" @click="showIncidentDetail = false"', $modal);
        $this->assertStringNotContainsString('title="Close window"', $modal);
    }

    // ------------------------------------- 2. the printed report keeps to the page

    public function test_the_incident_report_keeps_its_note_column_on_the_page(): void
    {
        $print = $this->source('resources/views/admin/partials/sakuna/_incident-report-print.blade.php');
        $css = $this->source('resources/css/app.css');

        $this->assertStringContainsString('<table class="rep-fixed">', $print);
        $this->assertStringContainsString('<colgroup><col style="width:22%"><col style="width:12%"><col style="width:20%"><col style="width:16%"><col style="width:30%"></colgroup>', $print);
        $this->assertStringContainsString("    text-align: left;\n    /* A long word or code breaks inside its cell", $css);
        $this->assertStringContainsString('overflow-wrap: anywhere;', $css);
        $this->assertStringContainsString(".rep-paper table.rep-fixed {\n    table-layout: fixed;\n}", $css);
        // The report takes the named page's 186 mm, over the general 210 mm rule.
        $this->assertStringContainsString("    body.dp-printing .rep-paper {\n        max-width: 186mm !important;\n    }", $css);
        $this->assertStringContainsString("    @page rep-portrait {\n        size: A4 portrait;\n        margin: 12mm 12mm 14mm;", $css);
        // The Dokyu sheet's general print rules are untouched.
        $this->assertStringContainsString("    @page {\n        size: A4 portrait;\n        margin: 0;\n    }\n\n    html, body {\n        width: 210mm !important;", $css);
    }

    // ------------------------------------- 8. events with a start and end time

    public function test_staff_set_a_start_and_end_time_for_an_event(): void
    {
        $view = $this->source('resources/views/admin/communications.blade.php');
        $js = $this->source('resources/js/scope-admin-records.js');

        $this->assertStringContainsString('<x-ui.input name="event_start_time" type="time" label="Start time" x-model="form.start_time" />', $view);
        $this->assertStringContainsString('name="event_end_time" type="time" label="End time" x-model="form.end_time"', $view);
        $this->assertStringNotContainsString('x-model="form.time"', $view);
        $this->assertStringContainsString('Time on record: <span class="font-medium text-ink-body" x-text="legacyTime"></span>', $view);
        // An end needs a start and comes after it.
        $this->assertStringContainsString("if (f.end_time && !f.start_time) return 'Set a start time before the end time.';", $js);
        $this->assertStringContainsString("if (f.start_time && f.end_time && f.end_time <= f.start_time) return 'The end time must be after the start time.';", $js);
        // Sent on create, and on an edit only when either changed.
        $this->assertStringContainsString('start_time: f.start_time || null, end_time: f.start_time ? (f.end_time || null) : null,', $js);
        $this->assertStringContainsString('if (f.start_time !== this.timeBase.start || f.end_time !== this.timeBase.end) {', $js);
        $this->assertStringContainsString("form.date + 'T' + (form.start_time || '23:59')", $this->source('resources/views/admin/communications/event-form-extras.blade.php'));
    }

    // ------------------------------------- the pages still render

    public function test_the_changed_pages_render(): void
    {
        foreach (['/admin/sakuna', '/admin/communications'] as $url) {
            $this->get($url)->assertOk();
        }
    }
}
