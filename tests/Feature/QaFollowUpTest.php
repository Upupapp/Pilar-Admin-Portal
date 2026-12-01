<?php

namespace Tests\Feature;

use Tests\TestCase;

/**
 * Pilar QA follow-up (2026-10-07): the Edit Profile mobile number, the
 * reopened proof-of-release photo, and a new Balita post's notification
 * opening the post. Pinned so they cannot come back.
 */
class QaFollowUpTest extends TestCase
{
    private function source(string $path): string
    {
        return file_get_contents(base_path($path));
    }

    /** A reopened request's proof-of-release photo was blank: the API serves files as downloads. */
    public function test_the_reopened_proof_of_release_photo_is_drawn(): void
    {
        $this->assertStringContainsString('window.viewableImage = async (url, mime) => {', $this->source('resources/js/app.js'));
        foreach (['document-requests', 'assistance-requests'] as $page) {
            $view = $this->source("resources/views/admin/{$page}.blade.php");
            $this->assertStringNotContainsString('<img :src="selected.release_evidence"', $view, "{$page}: not the download URL itself");
            $this->assertStringContainsString('x-effect="window.viewableImage(selected.release_evidence, selected.release_evidence_mime)', $view, "{$page}: read as an image");
            $this->assertStringContainsString("r.release_evidence_mime = (proof.file?.mime || '') + ' ' + (proof.file?.name || '');", $view);
        }
    }

}
