{{-- The front desk dashboard (owner, 18 Nov), the Front Desk Officer's home:
     GET /admin/dashboard/summary?area=desk. What came in today and how,
     what waits on staff, what is ready to hand over, who is booked today,
     accounts to verify and open tickets. Requests are counted as the request
     lists show them (scope, the services the account may view, and the
     confidential cases only for their own officers). --}}
@php($docs = route('admin.document-requests'))
<div x-data="areaDashboard('desk')" class="flex flex-col gap-[22px]">

    <x-admin.dashboards.toolbar eyebrow="Front desk dashboard">
        <p class="mt-0.5 text-[12.5px] text-ink-muted">Walk-ins, requests to hand over, appointments and accounts to verify.</p>
    </x-admin.dashboards.toolbar>

    <div x-show="loading && !data" class="grid gap-4 grid-cols-2 sm:grid-cols-3 xl:grid-cols-[repeat(auto-fit,minmax(140px,1fr))]">
        @for ($i = 0; $i < 6; $i++)
            <div class="surface-glass rounded-[22px] min-h-[120px] p-4 space-y-3"><x-ui.skeleton class="h-3 w-24" /><x-ui.skeleton class="h-9 w-16" /></div>
        @endfor
    </div>
    <div x-show="failed" x-cloak>
        <x-ui.error-state messageExpr="error" retryExpr="load()" :retryable="true" />
    </div>

    <template x-if="data">
        <div class="flex flex-col gap-[22px] transition-opacity duration-200" :class="loading && 'opacity-60'">

            <div class="grid gap-4 grid-cols-2 sm:grid-cols-3 xl:grid-cols-[repeat(auto-fit,minmax(140px,1fr))]">
                <div x-show="has('filed_today')"><x-ui.stat-card layout="compact" class="h-full" :href="$docs" label="Filed today" valueBind="num(k.filed_today)" icon="calendar-clock" color="gold" sublabelBind="num(k.filed) + ' in the period'" :delay="0" /></div>
                <div x-show="has('waiting')"><x-ui.stat-card layout="compact" class="h-full" :href="$docs . '?open=1'" label="Waiting on staff" valueBind="num(waitingTotal)" icon="inbox" color="orange" sublabelBind="waitingText" sublabelShortBind="waitingText.split(' · ').map((t) => t.split(' ')[0]).join(' + ')" :delay="40" /></div>
                <div x-show="has('ready_to_claim')"><x-ui.stat-card layout="compact" class="h-full" :href="$docs . '?status=Mark%20to%20Release'" label="Ready to claim" valueBind="num(readyTotal)" icon="package-check" color="green" sublabel="To hand over" :delay="80" /></div>
                <div x-show="has('appointments_today')"><x-ui.stat-card layout="compact" class="h-full" :href="route('admin.appointments')" label="Appointments today" valueBind="num(k.appointments_today && k.appointments_today.total)" icon="calendar-check" color="light" sublabelBind="num(apptCount('Completed')) + ' done · ' + num(Math.max(0, (k.appointments_today && k.appointments_today.total || 0) - apptCount('Completed'))) + ' to come'" :delay="120" /></div>
                <div x-show="has('accounts_to_verify')"><x-ui.stat-card layout="compact" class="h-full" :href="route('admin.constituents') . '?tab=citizen-verification'" label="Accounts to verify" valueBind="num(k.accounts_to_verify)" icon="user-round-check" color="purple" sublabelBind="k.identity_to_review ? plural(k.identity_to_review, 'ID check', 'ID checks') : 'Awaiting access'" :delay="160" /></div>
                <div x-show="has('tickets_open')"><x-ui.stat-card layout="compact" class="h-full" :href="route('admin.settings.feedback')" label="Open tickets" valueBind="num(k.tickets_open)" icon="message-square" color="brand" sublabelBind="k.tickets_mine ? num(k.tickets_mine) + ' assigned to you' : 'Resident feedback'" :delay="200" /></div>
            </div>

            {{-- The redesign (2026-12): what to hand over on the left; how the
                 period's requests came in, by day and by channel, on the right. --}}
            <div class="grid grid-cols-1 xl:grid-cols-12 gap-[18px]">
                <x-ui.card class="xl:col-span-5 flex flex-col gap-3">
                    <div class="flex items-end justify-between gap-3">
                        <div>
                            <h3 class="text-lg font-extrabold text-ink">Ready to claim</h3>
                            <p class="text-[12.5px] text-ink-muted">Oldest first</p>
                        </div>
                        <a href="{{ $docs }}?status=Mark%20to%20Release" class="shrink-0 whitespace-nowrap text-[13px] font-bold text-brand-600 hover:text-brand-700">View All</a>
                    </div>
                    <div class="flex-1 flex flex-col gap-2">
                        <template x-for="(r, i) in readyList.slice(0, 7)" :key="r.ref">
                            <a :href="requestUrl(r)" class="flex-1 flex items-center gap-3 px-3 py-2.5 rounded-2xl bg-white/60 border border-white/90 hover:bg-white/90 transition-colors duration-200">
                                <span class="w-10 h-10 rounded-full grid place-items-center shrink-0 text-[12.5px] font-extrabold" :class="chipTone(i)" x-text="initials(r.applicant)"></span>
                                <span class="min-w-0 flex-1">
                                    <span class="block text-[13px] font-bold text-ink leading-snug truncate" x-text="r.applicant"></span>
                                    <span class="block text-[12px] text-ink-body leading-snug truncate" x-text="r.service"></span>
                                    <span class="block font-mono text-[11px] text-ink-muted truncate" x-text="[r.ref, r.barangay ? 'Brgy. ' + r.barangay : r.office].filter(Boolean).join('  ·  ')"></span>
                                </span>
                                <span x-show="waited(r.since).text" class="shrink-0 rounded-full px-2.5 py-1 text-[11.5px] font-bold whitespace-nowrap" :class="waited(r.since).tone" x-text="waited(r.since).text"></span>
                            </a>
                        </template>
                        <div x-show="!readyList.length" class="flex-1 surface-pressed rounded-2xl px-4 py-5 text-center grid place-content-center">
                            <span class="mx-auto mb-2 w-10 h-10 rounded-full bg-emerald-50 text-emerald-600 grid place-items-center"><i data-lucide="circle-check" class="w-5 h-5"></i></span>
                            <p class="text-[13.5px] font-bold text-ink">Nothing waits to be handed over.</p>
                            <p class="mt-1 text-[12px] text-ink-muted">Released requests show here until the resident claims them.</p>
                        </div>
                    </div>
                </x-ui.card>

                <div class="xl:col-span-7 flex flex-col gap-[18px]">
                    <x-ui.card class="flex-1 flex flex-col gap-3">
                        <div class="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                            <div>
                                <h3 class="text-lg font-extrabold text-ink" x-text="charts.daily && charts.daily.weekly ? 'Requests filed, week by week' : 'Requests filed, day by day'"></h3>
                                <p class="text-[12.5px] text-ink-muted" x-text="data.period.label"></p>
                            </div>
                            <p class="flex items-center gap-3 text-[12.5px] font-semibold text-ink-body">
                                <span x-show="$store.session.can('dokyu')" class="flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-[3px] bg-[#2a82e0]"></span>Dokyu</span>
                                <span x-show="$store.session.can('tulong')" class="flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-[3px] bg-[#f29d12]"></span>Tulong</span>
                            </p>
                        </div>
                        <x-ui.clay-columns data="daily" :stacked="true" last-label="Today" label="Dokyu and Tulong requests filed in each day of the period" />
                    </x-ui.card>

                    <x-ui.card class="flex flex-col gap-3">
                        <div>
                            <h3 class="text-lg font-extrabold text-ink">How requests came in</h3>
                            <p class="text-[12.5px] text-ink-muted" x-text="'In the period · ' + plural(channelTotal, 'request', 'requests')"></p>
                        </div>
                        <div x-show="channels.length" role="img" :aria-label="channels.map((r) => r.label + ' ' + r.value).join(', ')" class="flex gap-[3px] h-3 rounded-full overflow-hidden">
                            <template x-for="r in channels" :key="r.label">
                                <div :style="'flex:' + r.value + ';background:' + r.color"></div>
                            </template>
                        </div>
                        <div class="flex flex-col gap-2">
                            <template x-for="r in channels" :key="r.label">
                                <div class="flex items-center gap-3 px-3.5 py-2.5 rounded-2xl surface-pressed-sm">
                                    <span class="w-2.5 h-2.5 rounded-[3px] shrink-0" :style="'background:' + r.color"></span>
                                    <span class="flex-1 min-w-0 text-[13px] font-semibold text-ink truncate" x-text="channelText(r.label)"></span>
                                    <span class="text-[14px] font-extrabold text-ink tabular-nums" x-text="num(r.value)"></span>
                                    <span class="w-10 text-right text-[12px] text-ink-muted tabular-nums" x-text="Math.round(r.value / Math.max(1, channelTotal) * 100) + '%'"></span>
                                </div>
                            </template>
                            <p x-show="!channels.length" class="py-4 text-center text-sm text-ink-muted">No requests filed in this period.</p>
                        </div>
                    </x-ui.card>
                </div>
            </div>

            <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-12 gap-[18px]">
                <x-ui.card class="md:col-span-2 xl:col-span-6 flex flex-col gap-2" x-show="lists.appointments_today">
                    <div class="flex items-center justify-between gap-3">
                        <h3 class="text-lg font-extrabold text-ink">Appointments today</h3>
                        <a href="{{ route('admin.appointments') }}" class="shrink-0 whitespace-nowrap text-[13px] font-bold text-brand-600 hover:text-brand-700">View All</a>
                    </div>
                    <div class="flex-1 flex flex-col">
                        <template x-for="(a, i) in appointments.slice(0, 6)" :key="a.ref">
                            <div class="flex-1 flex items-center gap-3 py-2.5" :class="i && 'border-t border-brand-600/[.09]'">
                                <span class="w-[72px] shrink-0 font-mono text-[12.5px] font-bold text-ink" x-text="apptTime(a.time)"></span>
                                <span class="w-2.5 h-2.5 rounded-full shrink-0" :class="apptTone(a.status).dot"></span>
                                <span class="min-w-0 flex-1">
                                    <span class="block text-[13px] font-bold text-ink truncate" x-text="a.resident || 'Resident'"></span>
                                    <span class="block text-[12px] text-ink-muted truncate" x-text="[a.schedule, a.office].filter(Boolean).join(' · ')"></span>
                                </span>
                                <span class="shrink-0 rounded-full px-2.5 py-1 text-[11.5px] font-bold" :class="apptTone(a.status).pill" x-text="a.status"></span>
                            </div>
                        </template>
                        <div x-show="!appointments.length" class="flex-1 surface-pressed rounded-2xl px-4 py-5 text-center grid place-content-center">
                            <p class="text-[13.5px] font-bold text-ink">No more appointments today.</p>
                            <p class="mt-1 text-[12px] text-ink-muted">Bookings for today show here as residents make them.</p>
                        </div>
                    </div>
                </x-ui.card>

                <x-ui.card class="xl:col-span-3 flex flex-col">
                    <h3 class="text-lg font-extrabold text-ink mb-4">Open requests by office</h3>
                    <x-ui.clay-bars rows="officeRows.slice(0, 6)" empty="No open requests." />
                </x-ui.card>

                <x-ui.card class="xl:col-span-3 flex flex-col gap-3" x-effect="if (brgyTab === 'all' && ($store.session.can('dokyu') || $store.session.can('tulong'))) brgyTab = $store.session.can('dokyu') ? 'dokyu' : 'tulong'">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                        <h3 class="text-lg font-extrabold text-ink leading-tight">Open by barangay</h3>
                        <div x-show="$store.session.can('dokyu') && $store.session.can('tulong')" class="inline-flex p-1 rounded-xl surface-pressed-sm shrink-0" role="tablist" aria-label="Module">
                            <button type="button" role="tab" :aria-selected="brgyTab === 'dokyu'" @click="brgyTab = 'dokyu'" class="px-2.5 py-1 rounded-[10px] text-[11.5px] transition-all duration-200" :class="brgyTab === 'dokyu' ? 'bg-white/85 text-brand-600 font-bold shadow-[0_1px_2px_rgb(11_23_48/.08)]' : 'font-semibold text-ink-muted hover:text-ink'">Dokyu</button>
                            <button type="button" role="tab" :aria-selected="brgyTab === 'tulong'" @click="brgyTab = 'tulong'" class="px-2.5 py-1 rounded-[10px] text-[11.5px] transition-all duration-200" :class="brgyTab === 'tulong' ? 'bg-white/85 text-brand-600 font-bold shadow-[0_1px_2px_rgb(11_23_48/.08)]' : 'font-semibold text-ink-muted hover:text-ink'">Tulong</button>
                        </div>
                    </div>
                    <x-ui.clay-bars rows="barangayRows.slice(0, 6)" empty="No open requests." />
                    <a x-show="brgyTab !== 'all' && barangayRows.length" :href="brgyTab === 'tulong' ? '{{ route('admin.assistance-requests') }}?open=1' : '{{ $docs }}?open=1'" class="inline-flex items-center gap-1 text-[13px] font-bold text-brand-600 hover:text-brand-700">
                        <span x-text="brgyTab === 'tulong' ? 'Open Tulong requests' : 'Open Dokyu requests'"></span><i data-lucide="arrow-right" class="w-4 h-4"></i>
                    </a>
                </x-ui.card>
            </div>

            {{-- What waits on the desk and what it did last: the list takes the
                 activity card's height and scrolls when it is longer. --}}
            <div class="grid grid-cols-1 xl:grid-cols-2 gap-[18px]">
                <div class="fit-row flex flex-col">
                    <x-admin.dashboards.action-list />
                </div>
                <x-admin.dashboards.activity />
            </div>
        </div>
    </template>
</div>
