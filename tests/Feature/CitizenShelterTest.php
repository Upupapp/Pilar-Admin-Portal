<?php

namespace Tests\Feature;

use Tests\TestCase;

/**
 * The resident's side of shelter and relief, Phase 3 (owner, 2026-10-27), on
 * the Emergency page: their own stays and relief, confirming an item came
 * (beside the paper signature, never instead of it), a mistake sent as a
 * support ticket, and a household list kept ready with consent while the LGU
 * has it on. The backend enforces ownership and the switch; these hold the
 * portal to its side.
 */
class CitizenShelterTest extends TestCase
{
    private function source(string $path): string
    {
        return file_get_contents(base_path($path));
    }

    public function test_staff_see_the_residents_answer_and_the_lists_residents_keep(): void
    {
        $relief = $this->source('resources/views/admin/partials/sakuna/tab-relief.blade.php');
        $evacuees = $this->source('resources/views/admin/partials/sakuna/tab-evacuees.blade.php');

        // The resident answers on the website too, so neither line says "in the app" (19 Nov).
        $this->assertStringContainsString("'Resident confirmed received' : 'Resident says not received'", $relief);
        $this->assertStringContainsString("? 'Confirmed received' + (reliefViewing", $relief);
        $this->assertStringNotContainsString('in the app', $relief);
        $this->assertStringContainsString("x-show=\"f.source === 'kept_by_resident'\"", $evacuees);
        $this->assertStringContainsString("'Filled from the list the resident keeps: '", $evacuees);
    }
}
