<?php

namespace Tests\Feature;

use Tests\TestCase;

/**
 * The owner's dashboard mock-ups of 1 Dec 2026: Tulong's "Assistance at a
 * glance" on the office dashboard, and the Sakuna dashboard's two halves
 * (incidents and response; evacuation and relief).
 */
class DashboardMockups1201Test extends TestCase
{
    private function source(string $path): string
    {
        return file_get_contents(base_path($path));
    }

    public function test_the_office_dashboard_shows_assistance_at_a_glance_once(): void
    {
        $view = $this->source('resources/views/components/admin/dashboards/department.blade.php');
        $js = $this->source('resources/js/dashboards.js');

        $this->assertStringContainsString('<section x-show="hasTulong" aria-labelledby="dept-glance"', $view);
        foreach (['label="Applications"', 'label="People served"', 'label="Cash released"', 'label="Awaiting release"', 'Assistance by program', 'People served by age', 'Applications by stage'] as $part) {
            $this->assertStringContainsString($part, $view, $part);
        }
        // The tiles the glance replaced are gone for an office with Tulong, not shown twice.
        $this->assertStringNotContainsString('label="Clients served"', $view);
        $this->assertStringNotContainsString('label="Amount released"', $view);
        $this->assertStringContainsString('<div x-show="!showPayments && !hasTulong"><x-ui.stat-card layout="compact" class="h-full" label="Received"', $view);

        // Tulong's own figures, never a document's.
        $this->assertStringContainsString("get tulongServices() { return (this.data?.by_service || []).filter((r) => r.type === 'tulong'); },", $js);
        $this->assertStringContainsString("awaiting: this.tulongOpen(['Ready for Release']),", $js);
        $this->assertStringContainsString("const approved = ['Assistance Processing', 'Ready for Release'];", $js);
    }

    public function test_the_sakuna_dashboard_has_a_response_half_and_a_relief_half(): void
    {
        $view = $this->source('resources/views/components/admin/dashboards/sakuna.blade.php');
        $js = $this->source('resources/js/dashboards.js');

        $this->assertStringContainsString('aria-label="Sakuna dashboard section"', $view);
        foreach (['Incident map', 'Response pipeline', 'Incident queue', 'title="Public advisories"', 'label="Awaiting validation"', 'label="Dispatched"',
            'Evacuation centre occupancy', 'Family support needs', 'Relief by barangay', 'Operational reports', 'label="Families sheltered"', 'label="Individuals sheltered"'] as $part) {
            $this->assertStringContainsString($part, $view, $part);
        }
        // The switch only for an account that reads both halves.
        $this->assertStringContainsString('get showSection() { return this.hasResponse && this.hasRelief; },', $js);
        // The stages in the Sakuna pages' words.
        $this->assertStringContainsString("'Under Verification': { label: 'Validated'", $js);
        $this->assertStringContainsString("Processing: { label: 'Dispatched'", $js);
    }

    public function test_the_incident_map_loads_leaflet_only_when_it_is_shown(): void
    {
        $js = $this->source('resources/js/dashboards.js');
        $map = $this->source('resources/js/sakuna-map.js');

        $this->assertStringContainsString("import('./sakuna-map').then((m) => {", $js);
        $this->assertStringNotContainsString("from './sakuna-map'", $js, 'a static import would put Leaflet on every dashboard');
        $this->assertStringContainsString('export function dashboardIncidentMap(el, { color, label, onFailed } = {}) {', $map);
        // Kept out of Alpine's proxy, which breaks a Leaflet map.
        $this->assertStringContainsString('el._dashMap = m.dashboardIncidentMap(el, {', $js);
    }
}
