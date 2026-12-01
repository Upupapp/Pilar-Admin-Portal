<?php

namespace Tests\Feature;

use Tests\TestCase;

/**
 * The citizen website after the app/web parity check of 2026-10-26: older
 * notifications reachable, Dokyu listing only what the server offers and
 * asking its table questions, Tulong counting only offered programs and
 * honouring show-if on tables, the Sakuna pop-up opening Emergency, Balita
 * previews opening their own post, Papeles taking only the app's file types,
 * and the Resident Profile shown view only once sent. These pin the source
 * that carries each; no resident data.
 */
class ParityCheckFixesTest extends TestCase
{
    private function source(string $path): string
    {
        return file_get_contents(base_path($path));
    }

    public function test_notifications_load_100_and_reach_older_pages_with_load_more(): void
    {
        // The stores and the lists moved to their own module (28 Nov 2026).
        $js = $this->source('resources/js/notifications.js');
        $page = $this->source('resources/views/components/notifications/page.blade.php');

        // 100 a page (the server's most) for residents and both Notifications pages, not its default 25; the staff bell keeps 25.
        $this->assertStringContainsString('export const NOTIFICATIONS_PER_PAGE = 100;', $js);
        $this->assertStringContainsString("Alpine.store('citizenNotifications', makeNotificationStore('/citizen/notifications', NOTIFICATIONS_PER_PAGE));", $js);
        $this->assertStringContainsString("Alpine.store('adminNotifications', makeNotificationStore('/admin/notifications'));", $js);
        $this->assertStringContainsString('newFeed() { return makeFeed(path, NOTIFICATIONS_PER_PAGE); },', $js);
        $this->assertStringContainsString('const pageParams = (page = null) => ({ ...(perPage ? { per_page: perPage } : {}), ...(page ? { page } : {}) });', $js);
        $this->assertStringContainsString('await api.get(path, { params: this.params() });', $js);

        // The next page while meta.last_page allows, added under what is shown, without repeats.
        $this->assertStringContainsString('get hasMore() { return this.state === \'loaded\' && this.page < this.lastPage; },', $js);
        $this->assertStringContainsString('await api.get(path, { params: this.params(next) });', $js);
        $this->assertStringContainsString('this.lastPage = Math.max(this.page, Number(result.meta?.last_page) || 1);', $js);
        $this->assertStringContainsString('...(result.data || []).map(notificationItem).filter((n) => !ids.has(n.id))', $js);

        // The quiet refresh keeps the pages already opened; the unread count stays the server's.
        $this->assertStringContainsString('if (quiet && this.page > 1) {', $js);
        $this->assertStringContainsString('this.serverUnread = Number.isInteger(result.meta?.unread) ? result.meta.unread : null;', $js);

        // A Load more on the page (both languages on the resident site), shown only while there is more.
        $this->assertStringContainsString('x-show="feed && feed.hasMore"', $page);
        $this->assertStringContainsString('@click="feed.loadMore()"', $page);
        $this->assertStringContainsString("{{ \$t('Load more', 'Mag-load pa') }}", $page);
    }

    public function test_a_shared_balita_post_can_open_in_the_phone_app(): void
    {
        // Android App Links: the app's manifest claims /citizen/announcements on
        // this site, and this file vouches for the app (2026-10-26).
        $links = json_decode($this->source('public/.well-known/assetlinks.json'), true);
        $this->assertSame('ph.gov.pilar.pilar_mobile', $links[0]['target']['package_name']);
        $this->assertSame(['delegate_permission/common.handle_all_urls'], $links[0]['relation']);
        $this->assertNotEmpty($links[0]['target']['sha256_cert_fingerprints']);
        $this->assertStringContainsString("copy(\$assetLinks, \$distDir.'/.well-known/assetlinks.json');", $this->source('export.php'));
    }
}
