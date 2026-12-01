@props(['active' => 'dashboard'])

<div
    x-show="mobileOpen"
    x-transition.opacity
    x-cloak
    @click="mobileOpen = false"
    class="fixed inset-0 bg-navy-950/60 z-40 lg:hidden"

        role="button"
        tabindex="0"
        @keydown.enter.prevent="mobileOpen = false"
        @keydown.space.prevent="mobileOpen = false"></div>

{{-- Light glass panel (redesign 2026-12), rounded and inset from the page on
     large screens; the mobile drawer stays full height and square. The
     entries are grouped under small headings; a heading hides when a role
     sees none of its entries, and turns into a thin rule when collapsed. --}}
@php
    // The Dokyu and Tulong badges count what each page's "Needs Action" card
    // counts, from the same lists (live test 2026-10-13: the badge said 1
    // while the page said 3 needed action).
    $needsAction = [
        'dokyu' => (require base_path('resources/data/admin/document-requests.php'))['actionStatuses'],
        'tulong' => (require base_path('resources/data/admin/assistance-requests.php'))['actionStatuses'],
    ];
@endphp
<aside
    x-init="$store.queueCounts.load('admin', @js($needsAction))"
    class="fixed lg:static inset-y-0 left-0 z-50 flex flex-col sidebar-glass lg:rounded-[28px] lg:my-0 lg:h-[calc(100vh/var(--ui-zoom)-2.5rem)] text-ink shrink-0 w-64 px-3.5 py-3.5 transition-transform duration-[260ms] ease-standard -translate-x-full lg:translate-x-0"
    :class="[collapsed ? 'lg:w-[76px]' : 'lg:w-64', mobileOpen ? 'translate-x-0' : '-translate-x-full']"
>
    <div class="flex items-center gap-3 px-0.5 pb-2 shrink-0">
        <span class="w-11 h-11 rounded-full bg-gold-400 shadow-clay-gold p-[2px] shrink-0">
            <img
                src="{{ asset('images/pilar/pilar-seal.png') }}"
                alt="Municipality of Pilar Seal"
                class="w-full h-full rounded-full object-cover"
            >
        </span>
        <div x-show="!collapsed" x-transition.opacity.duration.150ms class="min-w-0">
            <p class="text-[14px] font-extrabold leading-tight text-ink truncate" data-brand-name>Pilar LGU</p>
            <p class="text-xs text-ink-muted truncate">Administrative Portal</p>
        </div>
        <button aria-label="Close" @click="mobileOpen = false" class="ml-auto lg:hidden w-11 h-11 rounded-xl grid place-items-center text-ink-muted hover:bg-brand-50 hover:text-ink">
            <i data-lucide="x" class="w-5 h-5"></i>
        </button>
    </div>

    <div class="h-1 mx-1 mb-1.5 rounded-full seal-stripe shrink-0" aria-hidden="true"></div>

    <nav aria-label="Main" class="flex-1 overflow-y-auto scrollbar-thin -mx-1 px-1 pb-2 space-y-[2px]">
        <p x-show="!collapsed && (true)" x-cloak class="px-2.5 pt-3 pb-1 text-[10.5px] font-bold uppercase tracking-[.08em] text-ink-muted">Home</p>
        <div x-show="collapsed && (true)" x-cloak class="h-px mx-3 my-2 bg-brand-600/15" aria-hidden="true"></div>
        <x-ui.nav-item dense :href="route('admin.dashboard')" icon="layout-dashboard" label="Dashboard" :active="$active === 'dashboard'" />

        <p x-show="!collapsed && (($store.session.can('dokyu')) || ($store.session.can('tulong')) || ($store.session.canPerm('appt_bookings', 'view') || $store.session.canPerm('appt_schedules', 'view')) || ($store.session.can('payments')))" x-cloak class="px-2.5 pt-3 pb-1 text-[10.5px] font-bold uppercase tracking-[.08em] text-ink-muted">Services</p>
        <div x-show="collapsed && (($store.session.can('dokyu')) || ($store.session.can('tulong')) || ($store.session.canPerm('appt_bookings', 'view') || $store.session.canPerm('appt_schedules', 'view')) || ($store.session.can('payments')))" x-cloak class="h-px mx-3 my-2 bg-brand-600/15" aria-hidden="true"></div>
        <x-ui.nav-item dense :href="route('admin.document-requests')" icon="file-text" label="Dokyu" badgeBind="$store.queueCounts.dokyu" badgeTitle="$store.queueCounts.needsAction($store.queueCounts.dokyu)" :active="$active === 'document-requests'" moduleKey="dokyu" />
        <x-ui.nav-item dense :href="route('admin.assistance-requests')" icon="hand-heart" label="Tulong" badgeBind="$store.queueCounts.tulong" badgeTitle="$store.queueCounts.needsAction($store.queueCounts.tulong)" :active="$active === 'assistance-requests'" moduleKey="tulong" />
        {{-- Its own entry at the owner's request (2026-10-15), for whoever runs bookings or schedules. --}}
        <x-ui.nav-item dense :href="route('admin.appointments')" icon="calendar-clock" label="Appointments" :active="$active === 'appointments'"
            showIf="$store.session.canPerm('appt_bookings', 'view') || $store.session.canPerm('appt_schedules', 'view')" />
        <x-ui.nav-item dense :href="route('admin.payments')" icon="receipt" label="Payments" :active="$active === 'payments'" moduleKey="payments" />

        <p x-show="!collapsed && (($store.session.can('constituents')) || ($store.session.can('papeles')))" x-cloak class="px-2.5 pt-3 pb-1 text-[10.5px] font-bold uppercase tracking-[.08em] text-ink-muted">Records</p>
        <div x-show="collapsed && (($store.session.can('constituents')) || ($store.session.can('papeles')))" x-cloak class="h-px mx-3 my-2 bg-brand-600/15" aria-hidden="true"></div>
        <x-ui.nav-item dense :href="route('admin.constituents')" icon="users" label="Constituents" :active="$active === 'constituents'" moduleKey="constituents" />
        <x-ui.nav-item dense :href="route('admin.papeles')" icon="folder-open" label="Papeles" :active="$active === 'papeles'" moduleKey="papeles" />

        <p x-show="!collapsed && (($store.session.can('sakuna')) || ($store.session.can('communications') && ['comm_news','comm_banners','comm_events','comm_directory'].some((s) => $store.session.canPerm(s, 'view'))))" x-cloak class="px-2.5 pt-3 pb-1 text-[10.5px] font-bold uppercase tracking-[.08em] text-ink-muted">Response &amp; news</p>
        <div x-show="collapsed && (($store.session.can('sakuna')) || ($store.session.can('communications') && ['comm_news','comm_banners','comm_events','comm_directory'].some((s) => $store.session.canPerm(s, 'view'))))" x-cloak class="h-px mx-3 my-2 bg-brand-600/15" aria-hidden="true"></div>
        <x-ui.nav-item dense :href="route('admin.sakuna')" icon="shield-alert" label="Sakuna" :active="$active === 'sakuna'" moduleKey="sakuna" />
        {{-- One entry: the Blotter is a tab of Balita (the directory is
             Settings > Direktoryo since 2026-10-21). The owner wants as few
             sidebar entries as possible (2026-10-07). Shown to a role holding
             any of Balita's tabs. --}}
        <x-ui.nav-item dense :href="route('admin.communications')" icon="megaphone" label="Balita" :active="$active === 'communications'"
            showIf="$store.session.can('communications') && ['comm_news','comm_banners','comm_events','comm_directory'].some((s) => $store.session.canPerm(s, 'view'))" />

        <p x-show="!collapsed && (true)" x-cloak class="px-2.5 pt-3 pb-1 text-[10.5px] font-bold uppercase tracking-[.08em] text-ink-muted">Office</p>
        <div x-show="collapsed && (true)" x-cloak class="h-px mx-3 my-2 bg-brand-600/15" aria-hidden="true"></div>
        <x-ui.nav-item dense :href="route('admin.reports')" icon="file-chart-column" label="Reports & Analytics" :active="$active === 'reports'" moduleKey="reports" />
        <x-ui.nav-item dense :href="route('admin.users')" icon="user-cog" label="User Management" :active="$active === 'users'" moduleKey="user_management" />
        <x-ui.nav-item dense :href="route('admin.internal-forms')" icon="clipboard-list" label="Internal Forms" :active="$active === 'internal-forms'" />
        {{-- Settings, with its Feedback and Audit Logs tabs, is in the
             profile menu at the top right: the owner wants as few sidebar
             entries as possible (2026-10-07). Residents' Feedback is a tab of
             Settings (owner, 2026-11-18). --}}
    </nav>

    <div class="pt-3 shrink-0">
        <button
            type="button"
            @click="collapsed = !collapsed"
            :aria-label="collapsed ? 'Expand the menu' : 'Collapse the menu'"
            class="w-full h-11 hidden lg:flex items-center justify-center gap-2 rounded-2xl bg-white border border-brand-600/12 text-[13px] font-semibold text-ink-body hover:text-ink hover:bg-brand-50 shadow-[0_1px_2px_rgb(0_27_68/.04)] transition-colors"
        >
            <i data-lucide="panel-left-close" class="w-4 h-4 transition-transform duration-[160ms] ease-standard" :class="collapsed && 'rotate-180'"></i>
            <span x-show="!collapsed">Collapse</span>
        </button>
    </div>
</aside>
