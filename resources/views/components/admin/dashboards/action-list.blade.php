{{-- "Needs your action" (owner, 18 Nov): the work waiting on this account,
     each row counted and scoped by the server (GET /admin/dashboard/inbox,
     loaded once by dashboardHost) and opening the list it counts. Only items
     with a count come; none at all reads "Nothing waiting on you." --}}
{{-- Beside the trend and the donuts (xl:row-span-2) the card takes their
     height and a long list scrolls inside it (see .action-list in app.css). --}}
<div {{ $attributes->merge(['class' => 'action-list flex-1 min-h-0 flex flex-col']) }}>
    <x-ui.card class="h-full flex flex-col gap-3.5">
        <div class="flex items-center justify-between gap-3">
            <h3 class="text-lg font-extrabold text-ink">Needs your action</h3>
            <span x-show="shownInbox.length" x-cloak class="h-[26px] px-2.5 rounded-full clay-gold inline-flex items-center text-[12.5px] font-extrabold tabular-nums" x-text="Number(inboxTotal).toLocaleString('en-PH') + ' waiting'"></span>
        </div>
        <div x-show="!inboxReady" class="space-y-3 py-1">
            @for ($i = 0; $i < 3; $i++)
                <div class="flex items-center gap-3"><x-ui.skeleton class="h-[38px] w-[38px] rounded-xl" /><x-ui.skeleton class="h-4 flex-1" /></div>
            @endfor
        </div>
        {{-- The rows share the card's height (redesign 2026-12): beside a taller
             neighbour they grow instead of leaving an empty band. --}}
        <div x-show="inboxReady" x-cloak class="flex-1 min-h-0 overflow-y-auto scrollbar-thin -mr-1.5 pr-1.5 flex flex-col gap-2">
            <template x-for="(item, i) in shownInbox" :key="item.key">
                <a :href="item.href" class="group flex-1 min-h-[64px] flex items-center gap-3 px-3 py-2.5 rounded-2xl bg-white/60 border border-white/90 hover:bg-white/90 transition-colors duration-200">
                    <span class="w-[38px] h-[38px] rounded-xl grid place-items-center shrink-0" :class="inboxTone(item).icon">
                        <i :data-lucide="inboxIcon(item)" class="w-[18px] h-[18px]"></i>
                    </span>
                    <span class="min-w-0 flex-1">
                        <span class="block text-[14px] font-bold text-ink leading-snug" x-text="item.label"></span>
                        <span x-show="item.sublabel" class="block text-[12.5px] text-ink-muted leading-snug" x-text="item.sublabel"></span>
                    </span>
                    <span class="shrink-0 min-w-[30px] h-7 px-2 rounded-[10px] grid place-items-center text-[13.5px] font-extrabold tabular-nums" :class="inboxTone(item).pill" x-text="Number(item.count).toLocaleString('en-PH')"></span>
                </a>
            </template>
            <div x-show="!shownInbox.length" class="flex-1 surface-pressed rounded-2xl px-4 py-5 text-center grid place-content-center">
                <span class="mx-auto mb-2 w-10 h-10 rounded-full bg-emerald-50 text-emerald-600 grid place-items-center"><i data-lucide="circle-check" class="w-5 h-5"></i></span>
                <p class="text-[14.5px] font-bold text-ink">Nothing waiting on you.</p>
                <p class="mt-1 text-[12.5px] text-ink-muted">New work shows here as soon as it comes in.</p>
            </div>
        </div>
        <p x-show="inboxReady && shownInbox.length" x-cloak class="text-[12.5px] text-ink-muted">New work shows here as soon as it comes in.</p>
    </x-ui.card>
</div>
