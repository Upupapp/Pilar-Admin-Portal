{{-- The Records dashboard (owner, 18 Nov), the Records Officer's home: GET
     /admin/dashboard/summary?area=records. The resident registry and how well
     it is evidenced (the record verification ladder, axis 3), profiling,
     portal accounts and ID checks to verify, data quality and Papeles. Each
     figure only with its own permission; scoped by barangay. --}}
@php($people = route('admin.constituents'))
<div x-data="areaDashboard('records')" class="flex flex-col gap-[22px]">

    <x-admin.dashboards.toolbar eyebrow="Records dashboard">
        <p class="mt-0.5 text-[12.5px] text-ink-muted">The resident registry, profiling, accounts to verify and data quality.</p>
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
                <div x-show="has('residents')"><x-ui.stat-card layout="compact" class="h-full" :href="$people" label="Registered residents" valueBind="num(k.residents)" icon="users" color="brand" sublabelBind="[has('households') ? plural(k.households, 'household', 'households') : null, has('families') ? plural(k.families, 'family', 'families') : null].filter(Boolean).join(' · ') || num(k.residents_added) + ' added in the period'" :delay="0" /></div>
                <div x-show="has('profiled_pct')"><x-ui.stat-card layout="compact" class="h-full" :href="route('admin.resident-profiling')" label="Profiled" valueBind="Math.round(k.profiled_pct) + '%'" icon="user-round-search" color="green" sublabelBind="num(k.profiled) + ' of ' + num(k.of) + ' residents'" :delay="40" /></div>
                <div x-show="has('records_to_review')"><x-ui.stat-card layout="compact" class="h-full" :href="$people . '?tab=registry&verification=For%20Validation'" label="Profiles to review" valueBind="num(k.records_to_review)" icon="clock" color="orange" sublabelBind="num(ladder('Partially Verified')) + ' partially verified'" :delay="80" /></div>
                <div x-show="has('accounts_to_verify')"><x-ui.stat-card layout="compact" class="h-full" :href="$people . '?tab=citizen-verification'" label="Accounts to verify" valueBind="num(k.accounts_to_verify)" icon="user-round-check" color="light" sublabelBind="plural(k.identity_to_review, 'ID check', 'ID checks') + ' to review'" :delay="120" /></div>
                <div x-show="has('dq_open')"><x-ui.stat-card layout="compact" class="h-full" :href="$people . '?tab=data-quality'" label="Data quality issues" valueBind="num(k.dq_open)" icon="triangle-alert" color="red" sublabelBind="num(k.dq_mine) + ' assigned to you'" :delay="160" /></div>
                <div x-show="has('papeles_to_verify')"><x-ui.stat-card layout="compact" class="h-full" :href="route('admin.papeles')" label="Papeles to verify" valueBind="num(k.papeles_to_verify)" icon="folder-open" color="gold" sublabelBind="num(k.papeles_verified) + ' verified in the period'" :delay="200" /></div>
            </div>

            {{-- The redesign (2026-12): how well the records are evidenced on the
                 left; what was added, what is wrong and who lives here on the right. --}}
            <div class="grid grid-cols-1 xl:grid-cols-12 gap-[18px]">
                <x-ui.card class="xl:col-span-4 flex flex-col gap-3">
                    <div>
                        <h3 class="text-lg font-extrabold text-ink">Record verification</h3>
                        <p class="text-[12.5px] text-ink-muted">How well each record is evidenced</p>
                    </div>
                    <x-ui.clay-donut rows="ladderRows" total-label="Records" empty="No resident records yet." :keep-colors="true" />
                    <p class="rounded-2xl surface-pressed-sm px-3.5 py-3 text-[12px] leading-relaxed text-ink-body"><strong class="text-ink">Four levels of evidence.</strong> Verified records carry a checked ID; Partially Verified hold some proof; For Validation wait on a staff check; Unverified were self-declared.</p>
                </x-ui.card>

                <div class="xl:col-span-8 flex flex-col gap-[18px]">
                    <x-ui.card class="flex flex-col gap-3">
                        <div class="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                            <div>
                                <h3 class="text-lg font-extrabold text-ink">Residents and accounts added</h3>
                                <p class="text-[12.5px] text-ink-muted">Each of the last twelve months</p>
                            </div>
                            <p class="flex items-center gap-3 text-[12.5px] font-semibold text-ink-body">
                                <span class="flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-[3px] bg-[#2a82e0]"></span>Residents</span>
                                <span x-show="charts.trend && charts.trend.accounts_registered" class="flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-[3px] bg-[#a78bfa]"></span>Portal accounts</span>
                            </p>
                        </div>
                        <x-ui.clay-columns class="min-h-[220px]" data="trendColumns" label="Residents added and portal accounts registered in each of the last twelve months" />
                    </x-ui.card>

                    <div class="flex-1 grid gap-[18px] md:grid-cols-2">
                        <x-ui.card class="flex flex-col gap-2">
                            <div class="flex items-center justify-between gap-3">
                                <h3 class="text-lg font-extrabold text-ink">Data quality issues</h3>
                                <a href="{{ $people }}?tab=data-quality" class="shrink-0 whitespace-nowrap text-[13px] font-bold text-brand-600 hover:text-brand-700">View All</a>
                            </div>
                            <p class="flex items-baseline gap-2"><span class="text-[27.5px] font-extrabold leading-none text-rose-600 tabular-nums" x-text="num(dqTotal)"></span><span class="text-[12.5px] text-ink-muted">open, by type</span></p>
                            <x-ui.clay-bars rows="dqRows.slice(0, 5)" tone="rose" empty="No open data quality issues." />
                        </x-ui.card>

                        <x-ui.card class="flex flex-col gap-3" x-show="charts.demographics">
                            <div class="flex items-center justify-between gap-3">
                                <h3 class="text-lg font-extrabold text-ink">Residents</h3>
                                <span class="text-[12px] font-semibold text-ink-muted" x-text="plural(demo.people, 'person', 'persons')"></span>
                            </div>
                            <div x-show="demo.sex.length" role="img" :aria-label="demo.sex.map((r) => r.label + ' ' + r.value).join(', ')" class="flex gap-[3px] h-7 rounded-full overflow-hidden text-[11.5px] font-bold text-white">
                                <template x-for="r in demo.sex" :key="r.label">
                                    <div class="min-w-[44px] flex items-center px-2.5 whitespace-nowrap overflow-hidden" :style="'flex:' + r.value + ';background:' + r.color" x-text="r.label + ' ' + num(r.value)"></div>
                                </template>
                            </div>
                            <div class="flex-1 grid grid-cols-2 gap-2">
                                <template x-for="r in demo.sectors.slice(0, 6)" :key="r.label">
                                    <div class="rounded-2xl surface-pressed-sm px-3 py-2 flex flex-col justify-center">
                                        <p class="text-[11px] text-ink-muted truncate" x-text="r.label"></p>
                                        <p class="text-[15.5px] font-extrabold text-ink tabular-nums" x-text="num(r.value)"></p>
                                    </div>
                                </template>
                            </div>
                        </x-ui.card>
                    </div>
                </div>
            </div>

            {{-- One height for the three (redesign 2026-12): a long list scrolls in its card. --}}
            <div class="grid gap-[18px] grid-cols-[repeat(auto-fit,minmax(300px,1fr))] xl:auto-rows-[460px]">
                <x-ui.card class="flex flex-col" x-show="(charts.coverage_by_barangay || []).length">
                    <div class="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 mb-3">
                        <div>
                            <h3 class="text-lg font-extrabold text-ink">Profiling by barangay</h3>
                            <p class="text-[12.5px] text-ink-muted">Lowest first</p>
                        </div>
                        <a href="{{ route('admin.resident-profiling') }}" class="shrink-0 whitespace-nowrap text-[13px] font-bold text-brand-600 hover:text-brand-700">View All</a>
                    </div>
                    <x-ui.clay-bars class="min-h-0 overflow-y-auto scrollbar-thin -mr-1.5 pr-1.5" rows="coverageRows" empty="No profiling figures yet." />
                </x-ui.card>

                <x-ui.card class="flex flex-col gap-2" x-show="lists.to_review">
                    <div class="flex items-center justify-between gap-3">
                        <h3 class="text-lg font-extrabold text-ink">Profiles to review</h3>
                        <a href="{{ $people }}?tab=registry&verification=For%20Validation" class="shrink-0 whitespace-nowrap text-[13px] font-bold text-brand-600 hover:text-brand-700">View All</a>
                    </div>
                    <div class="flex-1 min-h-0 overflow-y-auto scrollbar-thin -mr-1.5 pr-1.5 flex flex-col">
                        <template x-for="(r, i) in toReview" :key="r.ref">
                            <a :href="'{{ $people }}?ref=' + encodeURIComponent(r.ref)" class="flex-1 flex items-center gap-3 px-1 py-2.5 rounded-xl hover:bg-white/40" :class="i && 'border-t border-brand-600/[.09]'">
                                <span class="w-9 h-9 rounded-full grid place-items-center shrink-0 text-[11.5px] font-extrabold bg-brand-100 text-brand-700" x-text="initials(r.name)"></span>
                                <span class="min-w-0 flex-1">
                                    <span class="block text-[13px] font-bold text-ink truncate" x-text="r.name"></span>
                                    <span class="block text-[11.5px] text-ink-muted truncate" x-text="'Brgy. ' + r.barangay + ' · ' + r.ref"></span>
                                </span>
                                <span class="shrink-0 text-[11.5px] font-semibold text-ink-muted" x-text="shortDate(r.since)"></span>
                            </a>
                        </template>
                        <div x-show="!toReview.length" class="flex-1 grid place-content-center py-6 text-center text-sm text-ink-muted">No profile waits for review.</div>
                    </div>
                </x-ui.card>

                <x-ui.card class="flex flex-col gap-2" x-show="lists.dq_mine">
                    <div class="flex items-center justify-between gap-3">
                        <h3 class="text-lg font-extrabold text-ink">Your data issues</h3>
                        <a href="{{ $people }}?tab=data-quality&mine=1" class="shrink-0 whitespace-nowrap text-[13px] font-bold text-brand-600 hover:text-brand-700">View All</a>
                    </div>
                    <div class="flex-1 min-h-0 overflow-y-auto scrollbar-thin -mr-1.5 pr-1.5 flex flex-col">
                        <template x-for="(r, i) in dqMine" :key="r.ref">
                            <div class="flex-1 flex items-start gap-3 px-1 py-2.5" :class="i && 'border-t border-brand-600/[.09]'">
                                <span class="w-9 h-9 rounded-xl grid place-items-center shrink-0 bg-rose-50 text-rose-600"><i data-lucide="triangle-alert" class="w-[18px] h-[18px]"></i></span>
                                <span class="min-w-0 flex-1">
                                    <span class="block text-[13px] font-bold text-ink leading-snug" x-text="r.type"></span>
                                    <span class="block text-[12px] text-ink-body break-words" x-text="r.description"></span>
                                    <span class="block text-[11px] text-ink-faint mt-0.5" x-text="[r.ref, r.barangay ? 'Brgy. ' + r.barangay : null, r.status].filter(Boolean).join(' · ')"></span>
                                </span>
                                <span x-show="r.severity" class="shrink-0 rounded-full px-2.5 py-0.5 text-[11.5px] font-bold" :class="severityPill(r.severity)" x-text="r.severity"></span>
                            </div>
                        </template>
                        <div x-show="!dqMine.length" class="flex-1 grid place-content-center py-6 text-center">
                            <span class="mx-auto mb-2 w-10 h-10 rounded-full bg-emerald-50 text-emerald-600 grid place-items-center"><i data-lucide="circle-check" class="w-5 h-5"></i></span>
                            <span class="text-sm font-semibold text-ink-muted">No data issue is assigned to you.</span>
                        </div>
                    </div>
                </x-ui.card>
            </div>

            <div class="grid grid-cols-1 xl:grid-cols-2 gap-[18px]">
                <div class="fit-row flex flex-col">
                    <x-admin.dashboards.action-list />
                </div>
                <x-admin.dashboards.activity />
            </div>
        </div>
    </template>
</div>
