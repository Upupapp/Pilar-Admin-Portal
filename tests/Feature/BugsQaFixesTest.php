<?php

namespace Tests\Feature;

use Tests\TestCase;

/**
 * "Pilar bugs QA" (2026-10-06): what a tester found on the staff site and
 * the resident site, pinned so it cannot come back. Each test is named for
 * what they saw.
 */
class BugsQaFixesTest extends TestCase
{
    private function source(string $path): string
    {
        return file_get_contents(base_path($path));
    }

    /** Closing the prepared document kept the edits, and they printed. */
    public function test_closing_or_cancelling_an_edit_puts_the_document_back(): void
    {
        // The page and its Prepared Document window (a lazy partial since 2026-11-25).
        $view = $this->source('resources/views/admin/document-requests.blade.php').$this->source('resources/views/lazy/dokyu-prepared-document.blade.php');

        $this->assertStringContainsString('set open(v) { if (!v && editingDocument) cancelDocumentEdits();', $view, 'closing the window while editing cancels');
        $this->assertStringContainsString('const editor = this.$refs.docEditor || this.getDocContentEl();', $view, 'found from the close path too, where $refs does not resolve');
        $this->assertStringContainsString('editor.innerHTML = this.documentEditBackup;', $view, 'the editor content is reset, not only the bound string');
        $this->assertStringContainsString('x-show="editingDocument" x-cloak @click="saveDocumentEdits()">Save changes', $view);
        $this->assertStringContainsString('x-show="editingDocument" x-cloak @click="cancelDocumentEdits()">Cancel', $view);
        $this->assertStringContainsString('x-show="!editingDocument" @click="printDocument()"', $view, 'nothing prints half-edited');

        $this->assertStringNotContainsString("'Document changes saved.'", $view);
        $this->assertStringContainsString('editedInWindow === selected?.ref', $view, 'an edit the server did not take says it is in this window only');

        $toolbar = $this->source('resources/views/components/citizen/document-editor-toolbar.blade.php');
        $this->assertStringNotContainsString('@click="saveDocumentEdits()"', $toolbar, 'one Save Changes, in the footer, not a second one in the toolbar');
        $this->assertStringContainsString("current: staffSite ? 'en'", $this->source('resources/js/app.js'), 'the staff site is English-only (TAB 09), the shared editor included');

        $modal = $this->source('resources/views/components/ui/modal.blade.php');
        $this->assertStringContainsString('@click.outside="if (!$event.target.closest(\'[data-modal-layer], [data-modal-overlay]\')) open = false"', $modal, 'a click in the document window, a viewer or the camera does not close the request behind it');
        $this->assertStringContainsString('data-modal-layer', $modal);
        $this->assertStringContainsString('@keydown.escape.window="if (window.closesOnEscape($el)) open = false"', $modal, 'Escape closes only the window on top');
        $this->assertStringContainsString('x-effect="window.modalLayer($el, open)"', $modal);
        $app = $this->source('resources/js/app.js');
        $this->assertStringContainsString('window.closesOnEscape = (layer) =>', $app);
        $this->assertStringContainsString("if (e.key === 'Escape') { e.stopPropagation(); done(null); }", $app, 'Escape in the camera leaves the request open');
        foreach (['document-requests', 'assistance-requests', 'papeles'] as $page) {
            $this->assertStringContainsString('data-modal-overlay x-show="previewDoc"', $this->source("resources/views/admin/{$page}.blade.php"), "{$page}: Escape on the document viewer closes the viewer only");
        }
    }

    /** A Business Permit reached Released with 2 of its 7 documents checked. */
    public function test_approve_waits_until_every_document_is_accepted(): void
    {
        $view = $this->source('resources/views/admin/document-requests.blade.php');

        $this->assertStringContainsString('get approveBlocked()', $view);
        $this->assertStringContainsString('x-bind:disabled="processing || !!approveBlocked', $view);
        $this->assertStringContainsString('x-text="approveBlocked"', $view, 'and says why');
        $this->assertStringContainsString("'Waiting for the resident to replace '", $view, 'a flagged document is waited for, not approved');
        $this->assertStringContainsString("if (this.primaryPermission === 'release') return this.selected?.status === 'Mark to Release' ? this.feeOwed : '';", $view, 'Release waits for the receipt, as the server does (FEE_NOT_PAID)');
        $this->assertStringContainsString('p.receipt_no || p.provisional', $view, 'a provisional fee cannot be receipted, so it does not hold the release');
        $this->assertStringContainsString('x-bind:disabled="!method || processing || payments[selected].provisional"', $this->source('resources/views/admin/payments.blade.php'), 'the cashier is told before trying');
    }

    /** "Take Photo" opened the file picker on a computer. */
    public function test_take_photo_opens_the_camera_on_a_computer(): void
    {
        $this->assertStringContainsString('window.takePhoto = async () =>', $this->source('resources/js/app.js'));
        foreach (['resources/views/admin/document-requests.blade.php', 'resources/views/admin/assistance-requests.blade.php'] as $path) {
            $this->assertStringContainsString('const shot = await window.takePhoto();', $this->source($path), $path);
        }
    }

    /** The dashboard's Open Requests by Barangay View All opened the Government Directory, under Balita. */
    public function test_open_requests_by_barangay_open_the_requests_they_count(): void
    {
        $dash = $this->source('resources/views/admin/dashboard.blade.php');
        $this->assertStringNotContainsString("route('admin.directory') }}\" class=\"text-xs font-medium text-brand-600 hover:underline\">View All", $dash);
        $this->assertStringContainsString("{{ route('admin.document-requests') }}?open=1", $dash);
        $this->assertStringContainsString("{{ route('admin.assistance-requests') }}?open=1", $dash);
        // Owner, 2026-10-07: no per-module line under each barangay (neither a link nor text).
        $this->assertStringNotContainsString("'Dokyu ' + brgy.dokyu", $dash);
        $this->assertStringNotContainsString("'Tulong ' + brgy.tulong", $dash);
        $this->assertStringNotContainsString("?open=1&barangay=' + encodeURIComponent(brgy.name)", $dash);

        foreach (['document-requests', 'assistance-requests'] as $page) {
            $view = $this->source("resources/views/admin/{$page}.blade.php");
            $this->assertStringContainsString("if (params.get('open') === '1') { this.openOnly = true;", $view, "{$page}: open only, from the address");
            $this->assertStringContainsString('(!this.openOnly || !this.terminalStatuses.includes(r.status))', $view, $page);
        }
    }

    /** Every uploaded document had to be downloaded to be read. */
    public function test_documents_are_read_in_the_portal_without_running_them(): void
    {
        $app = $this->source('resources/js/app.js');
        $this->assertStringContainsString("import('pdfjs-dist')", $app, 'loaded only when a PDF is shown');
        $this->assertStringContainsString('isEvalSupported: false, enableXfa: false', $app, 'nothing in a PDF runs');
        $this->assertStringContainsString("Alpine.data('pdfPreview'", $app);
        $this->assertStringContainsString('window.imageBlobUrl = async (url, type) =>', $app, 'an uploaded photo is shown too, read as bytes');
        $this->assertStringContainsString('image\/(png|jpe?g|gif|webp)', $app, 'raster images only: nothing in them runs');
        foreach (['document-requests', 'assistance-requests', 'papeles'] as $page) {
            $this->assertStringContainsString('<img x-show="image" x-cloak :src="image"', $this->source("resources/views/admin/{$page}.blade.php"), "{$page}: the eye icon shows a photo");
            if ($page !== 'papeles') {
                $this->assertStringContainsString('preview_asset: null,', $this->source("resources/views/admin/{$page}.blade.php"), "{$page}: not the download URL in a plain img, which shows blank");
            }
        }
        $this->assertStringContainsString("? 'assets/[name]-[hash].js'", $this->source('vite.config.js'), 'the worker is named .js, or a host serves it as octet-stream and nothing draws');

        foreach ([
            'resources/views/admin/document-requests.blade.php',
            'resources/views/admin/assistance-requests.blade.php',
            'resources/views/admin/papeles.blade.php',
            'resources/views/admin/constituents/modal-citizen-account.blade.php',
        ] as $path) {
            $this->assertStringContainsString('x-data="pdfPreview"', $this->source($path), $path);
            $this->assertStringNotContainsString('uploaded files are never opened inside the portal', $this->source($path), $path);
        }
        $this->assertStringContainsString("'/admin/papeles/' + doc.id + '/view'", $this->source('resources/views/admin/papeles.blade.php'), 'Papeles reads with view, not export');
    }
}
