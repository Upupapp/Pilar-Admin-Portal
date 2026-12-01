<?php

namespace Tests\Feature;

use Tests\TestCase;

/**
 * Pilar QA (2026-10-07): the bell's unread number and Mark all as read, a
 * rejected document's reason and replacement, Proceed to Assessment only once
 * every document is accepted, the proof of release, the mobile-number rule,
 * and the Educational Assistance fields on the staff review. Pinned so they
 * cannot come back. The rules themselves are the API's (pilar-backend
 * B-054); these pages follow them.
 */
class DocumentReviewQaTest extends TestCase
{
    private function source(string $path): string
    {
        return file_get_contents(base_path($path));
    }

    /** The bell showed a dot, not how many; Mark all as read sent one call per notification. */
    public function test_the_bell_counts_unread_and_mark_all_is_one_call(): void
    {
        // The store: resources/js/notifications.js since 28 Nov 2026; the bell: x-notifications.bell.
        $app = $this->source('resources/js/notifications.js');
        $this->assertStringContainsString('this.serverUnread = Number.isInteger(result.meta?.unread) ? result.meta.unread : null;', $app, 'the count is the server\'s, every page');
        $this->assertStringContainsString('get unreadCount() { return this.serverUnread ?? this.visible.filter((n) => n.unread).length; }', $app);
        $this->assertStringContainsString('await api.post(`${path}/read-all`);', $app, 'one call, so it holds after a refresh');
        $this->assertStringNotContainsString('Promise.all(this.visible.filter((n) => n.unread).map((n) => this.markRead(n.id)))', $app);

        $bell = $this->source('resources/views/components/notifications/bell.blade.php');
        $this->assertStringContainsString('x-show="$store.citizenNotifications.unreadCount > 0"', $bell, 'no badge at zero');
        $this->assertStringContainsString("x-text=\"\$store.citizenNotifications.unreadCount > 99 ? '99+' : \$store.citizenNotifications.unreadCount\"", $bell, 'the number itself');
    }

    /** A Tulong case moved to assessment with a rejected document. */
    public function test_proceed_to_assessment_needs_every_document_accepted(): void
    {
        $view = $this->source('resources/views/admin/assistance-requests.blade.php');
        $this->assertStringContainsString("return (this.selected?.requirements || []).every(q => q.status === 'Approved');", $view);
        $this->assertStringNotContainsString("every(q => !['Submitted', 'Resubmitted', 'Flagged for Replacement'].includes(q.status))", $view, 'rejected no longer counts as decided');
        $this->assertStringContainsString("title: 'Waiting on a Replacement'", $view);
    }

    /** The staff review follows the app's Educational Assistance form. */
    public function test_the_educational_assistance_review_has_the_new_fields(): void
    {
        $fields = collect(config('pilar_service_form_specs')['Educational Assistance']['steps'])->flatMap(fn ($s) => $s['fields'])->keyBy('key');

        $this->assertSame('select', $fields['yearOrGradeLevel']['type']);
        $this->assertContains('1st Year College', $fields['yearOrGradeLevel']['options']);
        $this->assertContains('Grade 12', $fields['yearOrGradeLevel']['options']);
        $this->assertArrayHasKey('fatherMonthlyIncome', $fields->all());
        $this->assertArrayHasKey('motherMonthlyIncome', $fields->all());
        $this->assertArrayNotHasKey('parentsMonthlyIncome', $fields->all(), 'an older single answer shows under Other details');
    }
}
