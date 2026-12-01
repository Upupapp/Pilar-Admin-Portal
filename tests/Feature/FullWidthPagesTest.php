<?php

namespace Tests\Feature;

use Tests\TestCase;

/**
 * No empty band on the right (owner, 2026-11-17, on Mga Abiso: "i do not want
 * that empty spaces on the right side ... fix also similar screens all
 * throughout the system"). A page's content spans the width beside the menu;
 * reading text that would run too long is set in columns instead of being
 * held to a narrow strip. Found by measuring every page and tab at 1440 px.
 */
class FullWidthPagesTest extends TestCase
{
    private function source(string $path): string
    {
        return file_get_contents(base_path($path));
    }

    /** 2026-11-17: the MIO dashboard said "Live counts" over an empty band (no count for its role). */
    public function test_a_role_without_counts_gets_no_empty_count_grid(): void
    {
        $dash = $this->source('resources/views/admin/dashboard.blade.php');
        $cond = "\$store.session.can('constituents') || \$store.session.can('dokyu') || \$store.session.can('tulong')";
        // Redesign 2026-12: the "Live counts" line is gone; the report button
        // shares the tabs row.
        $this->assertStringNotContainsString('Live counts, updated as they change.', $dash);
        $this->assertStringContainsString('<div x-show="'.$cond.'" class="grid gap-4 grid-cols-2', $dash);
        // The requests cards only with Dokyu or Tulong (18 Nov: a residents-only
        // account read "No open requests" forever beside one stretched tile).
        $this->assertStringContainsString('<div x-show="hasCounts" x-cloak class="md:col-span-2 xl:col-span-8">', $dash);
        // A row of one card spans the page: Needs your action alone takes the whole row.
        $this->assertStringContainsString("<x-admin.dashboards.action-list ::class=\"hasCounts ? 'md:col-span-2 xl:col-span-4 xl:row-span-2' : 'md:col-span-2 xl:col-span-12'\" />", $dash);
    }

}
