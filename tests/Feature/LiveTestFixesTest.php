<?php

namespace Tests\Feature;

use Tests\TestCase;

/**
 * The live test of 2026-10-07 (report XUgnEPLB…): the website findings it
 * raised, each pinned so it cannot come back.
 */
class LiveTestFixesTest extends TestCase
{
    private function source(string $path): string
    {
        return file_get_contents(base_path($path));
    }

    /** PR-1, PR-2, PR-5: security and caching headers, from this build's API origin. */
    public function test_the_export_writes_security_headers_for_its_own_api(): void
    {
        require_once base_path('build/export_manifest.php');
        $headers = pilar_response_headers('https://api.example.test');

        $this->assertStringContainsString("connect-src 'self' https://api.example.test", $headers);
        $this->assertStringContainsString("frame-ancestors 'none'", $headers);
        $this->assertStringContainsString("object-src 'none'", $headers);
        $this->assertStringContainsString('X-Content-Type-Options: nosniff', $headers);
        $this->assertStringContainsString("/admin/*\n  X-Robots-Tag: noindex, nofollow", $headers);
        $this->assertStringContainsString("/build/assets/*\n  Cache-Control: public, max-age=31536000, immutable", $headers);
        $this->assertStringContainsString("file_put_contents(\$distDir.'/_headers', pilar_response_headers(\$apiOrigin));", $this->source('export.php'));
        $this->assertStringContainsString('Disallow: /admin/', $this->source('public/robots.txt'));
    }

    /** The CSP allows no inline script: no page may carry an inline handler. */
    public function test_no_page_uses_an_inline_event_handler(): void
    {
        $files = new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator(base_path('resources/views')));
        foreach ($files as $file) {
            if (! str_ends_with($file->getFilename(), '.blade.php')) {
                continue;
            }
            $this->assertDoesNotMatchRegularExpression('/\son(error|click|load|change|submit)="/', file_get_contents($file->getPathname()), $file->getPathname());
        }
    }

    /** NAV-4, NAV-1, UX-17: Sakuna's tabs wrap, Send alert is in the header, a moved link says so, incidents use their own words. */
    public function test_sakuna_alerts_are_never_off_screen(): void
    {
        $sakuna = $this->source('resources/views/admin/sakuna.blade.php');
        // Sakuna Redesign (2026-11-02): underline tabs, still wrapping, never scrolled off.
        $this->assertStringContainsString('<nav aria-label="Sakuna sections" class="flex flex-wrap px-2">', $sakuna);
        $this->assertStringNotContainsString('min-w-max', $sakuna);
        $this->assertStringContainsString("(window.location.href = tabUrls['alerts'] + '?compose=1')", $sakuna);
        $this->assertStringContainsString("params.set('no_access', this.activeTab);", $sakuna);
        $this->assertStringContainsString("'Processing': 'Dispatched',", $sakuna);
        $this->assertStringContainsString('x-text="incidentStatusLabel(inc.status)"', $this->source('resources/views/admin/partials/sakuna/tab-incidents.blade.php'));
    }

    /** Owner, 2026-10-07: as few sidebar entries as possible. The Blotter is a tab of Balita; Settings, with Feedback and Audit Logs, is in the profile menu. */
    public function test_the_staff_sidebar_keeps_balita_whole_and_settings_in_the_profile_menu(): void
    {
        $sidebar = $this->source('resources/views/components/admin/sidebar.blade.php');
        $this->assertSame(1, substr_count($sidebar, ":href=\"route('admin.communications')\""), 'one Balita entry');
        $this->assertStringContainsString('label="Balita" :active="$active === \'communications\'"', $sidebar);
        foreach (['Balita & Events', 'label="Directory"', 'label="Blotter"', 'label="Settings"', 'label="Audit Logs"', 'label="Support Tickets"'] as $gone) {
            $this->assertStringNotContainsString($gone, $sidebar, $gone);
        }
        // Support tickets were Balita's Feedback tab (scope round 2026-10-15),
        // with a sidebar entry for desk-only staff; since 2026-11-18 they are
        // Settings > Feedback, and the sidebar has no Feedback entry at all.
        $this->assertStringNotContainsString('Support Tickets', $this->source('resources/views/admin/settings.blade.php'));
        $this->assertStringNotContainsString('label="Feedback"', $sidebar);
        $this->assertStringNotContainsString('admin.communications.feedback', $sidebar);

        $balita = $this->source('resources/views/admin/communications.blade.php');
        $this->assertStringContainsString('<x-layouts.admin title="Balita"', $balita);
        $this->assertStringNotContainsString('inGroup(', $balita);
        foreach (['balita', 'banners', 'events', 'blotter'] as $tab) {
            $this->assertStringContainsString("<button x-show=\"tabAllowed('{$tab}')\" @click=\"go('{$tab}')\"", $balita, $tab);
        }
        $this->assertStringNotContainsString("tabAllowed('feedback')", $balita);
        $this->assertStringContainsString('<i data-lucide="settings" class="w-4 h-4 text-ink-muted"></i>Settings', $this->source('resources/views/components/admin/topbar.blade.php'));
        $this->assertStringContainsString("'audit-logs' => ['scroll-text', 'Audit Logs'", $this->source('resources/views/admin/settings.blade.php'));
    }

    /** 2026-10-07: Log Blotter Entry covered only the page area. A page's fade-in must leave no transform behind. */
    public function test_a_page_fade_in_leaves_no_transform_that_traps_a_dialog(): void
    {
        $css = $this->source('resources/css/app.css');
        $this->assertStringContainsString('--animate-fade-up: fade-up 0.5s cubic-bezier(0.16, 1, 0.3, 1) backwards;', $css);
        $this->assertMatchesRegularExpression('/@keyframes fade-up \{\s*from \{[^}]*\}\s*to \{ opacity: 1; transform: none; \}/', $css);
    }

    /** 2026-10-07: a doughnut's tooltip covered its centre total. The centre shows the hovered slice instead. */
    public function test_doughnuts_show_the_hovered_slice_in_the_centre_not_a_tooltip(): void
    {
        $js = $this->source('resources/js/app.js');
        // 2026-10-08: one look for every chart; Chart.js is gone.
        $this->assertStringContainsString("Alpine.data('clayDonut'", $js);
        $this->assertStringNotContainsString("import('chart.js')", $js);
        // The clay doughnut (dashboard, reports): the centre is the total or the hovered slice.
        $donut = $this->source('resources/views/components/ui/clay-donut.blade.php');
        $this->assertStringContainsString('x-effect="draw({{ $rows }})" @mouseleave="hover = null"', $donut);
        $this->assertStringContainsString("rows[hover].label + ' · ' + pct(rows[hover]) + '%'", $donut);
        foreach ([
            'resources/views/admin/dashboard.blade.php' => ['<x-ui.clay-donut rows="docStatus"', '<x-ui.clay-donut rows="assistStatus"'],
            'resources/views/admin/reports.blade.php' => ['<x-ui.clay-donut rows="internalOfficeSplit"', '<x-ui.clay-donut rows="incidentSeveritySplit"'],
            'resources/views/admin/constituents/tab-profiling.blade.php' => ['<x-ui.clay-donut rows="barangayStatusBreakdown"'],
            'resources/views/admin/partials/sakuna/tab-reports.blade.php' => ['<x-ui.clay-donut rows="reportTypeBreakdown()', '<x-ui.clay-trend data="{ labels: reportTrendLabels()'],
        ] as $path => $draws) {
            $view = $this->source($path);
            foreach ($draws as $draw) {
                $this->assertStringContainsString($draw, $view, $path);
            }
            $this->assertStringNotContainsString("type: 'doughnut'", $view, $path.': one shared chart');
        }
    }

    /** UX-4, UX-13, UX-14, UX-5: one word per thing; counts that agree; offices spelled out; one close button. */
    public function test_staff_pages_use_one_word_per_thing(): void
    {
        $constituents = $this->source('resources/views/admin/constituents.blade.php');
        $this->assertStringContainsString('label="Records Confirmed"', $constituents);
        $this->assertStringContainsString(':title="verificationQueueBreakdown"', $constituents);
        $this->assertStringContainsString('label="Archived or Rejected"', $this->source('resources/views/admin/users.blade.php'));
        $this->assertStringContainsString("officeNames: { hr: 'HR (MHRMO)'", $this->source('resources/views/admin/internal-forms.blade.php'));
        $this->assertStringContainsString('@if($title)', $this->source('resources/views/components/ui/modal.blade.php'));
    }

}
