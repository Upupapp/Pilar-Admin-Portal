{{-- The Sakuna dashboard (owner, 18 Nov): GET /admin/dashboard/summary?area=sakuna,
     the MDRRMO's home and a tab for the Information Officer and the
     administrators. Sakuna is scoped by barangay only (the MDRRMO is
     municipal here); each block needs its own submodule. The head's wording
     where the account publishes alerts, the staff's otherwise.

     Two halves (dashboard mock-ups, 2026-12-01): "Incidents and response"
     (the stages, a map of the open incidents, the queue, the public
     advisories) and "Evacuation and relief" (occupancy against capacity, what
     the families need, relief by barangay, the operational reports). The
     switch shows only to an account that reads both. --}}
<div x-data="areaDashboard('sakuna')" class="flex flex-col gap-[22px]">

    <x-admin.dashboards.toolbar eyebrow="Sakuna dashboard" :sakuna-reports="true">
        <p class="mt-0.5 text-[13px] text-ink-muted">Incidents, evacuation, alerts and relief, as they stand now and in the period.</p>
    </x-admin.dashboards.toolbar>

    <div x-show="loading && !data" class="grid gap-4 grid-cols-2 sm:grid-cols-4">
        @for ($i = 0; $i < 4; $i++)
            <div class="surface-glass rounded-[22px] min-h-[120px] p-4 space-y-3"><x-ui.skeleton class="h-3 w-24" /><x-ui.skeleton class="h-9 w-16" /></div>
        @endfor
    </div>
    <div x-show="failed" x-cloak>
        <x-ui.error-state messageExpr="error" retryExpr="load()" :retryable="true" />
    </div>

    <template x-if="data">
        <div class="flex flex-col gap-[22px] transition-opacity duration-200" :class="loading && 'opacity-60'">

            <div x-show="showSection" class="inline-flex self-start flex-wrap p-1 rounded-2xl surface-pressed-sm max-w-full" role="tablist" aria-label="Sakuna dashboard section">
                <button type="button" role="tab" :aria-selected="activeSection === 'response'" @click="section = 'response'; $nextTick(() => window.renderIcons?.())" class="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-[13.5px] transition-all duration-200" :class="activeSection === 'response' ? 'bg-white/85 text-brand-600 font-bold shadow-[0_1px_2px_rgb(11_23_48/.08)]' : 'font-semibold text-ink-muted hover:text-ink'"><i data-lucide="siren" class="w-4 h-4"></i>Incidents and response</button>
                <button type="button" role="tab" :aria-selected="activeSection === 'relief'" @click="section = 'relief'; $nextTick(() => window.renderIcons?.())" class="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-[13.5px] transition-all duration-200" :class="activeSection === 'relief' ? 'bg-white/85 text-brand-600 font-bold shadow-[0_1px_2px_rgb(11_23_48/.08)]' : 'font-semibold text-ink-muted hover:text-ink'"><i data-lucide="house" class="w-4 h-4"></i>Evacuation and relief</button>
            </div>

            {{-- ───────────── Incidents and response ───────────── --}}
            <div x-show="activeSection === 'response'" class="flex flex-col gap-[22px]">
                <div class="grid gap-4 grid-cols-2 sm:grid-cols-[repeat(auto-fit,minmax(170px,1fr))]">
                    <div x-show="has('incidents_open')"><x-ui.stat-card layout="compact" class="h-full" :href="route('admin.sakuna.incidents')" label="Open incidents" valueBind="num(k.incidents_open)" icon="siren" color="red" sublabelBind="num(k.incidents_in_period) + ' in the period'" :delay="0" /></div>
                    <div x-show="has('incidents_to_validate')"><x-ui.stat-card layout="compact" class="h-full" :href="route('admin.sakuna.incidents') . '?status=Submitted'" label="Awaiting validation" valueBind="num(k.incidents_to_validate)" icon="clock" color="orange" sublabelBind="assigns ? 'Not yet validated' : num(k.incidents_mine) + ' assigned to you'" :delay="40" /></div>
                    <div x-show="has('incidents_dispatched')"><x-ui.stat-card layout="compact" class="h-full" :href="route('admin.sakuna.incidents') . '?status=Processing'" label="Dispatched" valueBind="num(k.incidents_dispatched)" icon="flame" color="brand" sublabel="Responders sent" :delay="80" /></div>
                    <div x-show="has('alerts_live')"><x-ui.stat-card layout="compact" class="h-full" :href="route('admin.sakuna.alerts')" label="Live public alerts" valueBind="num(k.alerts_live)" icon="bell-ring" color="gold" sublabelBind="plural(k.alerts_drafts, 'draft', 'drafts') + (publishes ? ' to publish' : ' waiting for the head')" :delay="120" /></div>
                    <div x-show="has('missing')"><x-ui.stat-card layout="compact" class="h-full" :href="route('admin.sakuna.missing-persons')" label="Missing persons" valueBind="num(k.missing)" icon="user-round-search" color="slate" sublabelBind="num(k.unidentified) + ' not identified'" :delay="160" /></div>
                </div>

                <div x-show="has('incidents_open')" class="grid grid-cols-1 xl:grid-cols-5 gap-5">
                    <x-ui.card class="xl:col-span-3 flex flex-col">
                        <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 mb-3">
                            <h3 class="text-lg font-extrabold text-ink">Incident map</h3>
                            <ul class="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] font-semibold text-ink-muted" aria-label="Map legend">
                                <template x-for="p in mapLegend" :key="p.key">
                                    <li class="flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-full" :style="'background:' + p.color"></span><span x-text="p.label"></span></li>
                                </template>
                            </ul>
                        </div>
                        <div class="relative flex-1 min-h-[300px] rounded-2xl overflow-hidden border border-brand-600/10">
                            <div x-init="mountMap($el)" x-effect="redrawMap($el)" class="sakuna-map" style="position: absolute; inset: 0;" role="application" aria-label="Map of the open incidents. Select a marker for its summary."></div>
                            <p x-show="!mapPoints.length && !mapFailed" class="pointer-events-none absolute inset-x-0 bottom-3 mx-auto w-fit max-w-[90%] text-center z-[500] text-[12.5px] font-semibold text-ink-body bg-white/95 rounded-full px-3 py-1.5 shadow-sm">No open incident has a map location.</p>
                            <p x-show="mapFailed" x-cloak class="absolute inset-0 z-[500] grid place-items-center px-6 text-center text-[13px] font-semibold text-ink-muted bg-white/80">The map could not load. The incidents are in the queue below.</p>
                        </div>
                        <p x-show="k.incidents_unmapped" x-cloak class="mt-2.5 flex items-start gap-1.5 text-[12px] text-ink-muted">
                            <i data-lucide="map-pin-off" class="w-3.5 h-3.5 mt-px shrink-0"></i>
                            <span x-text="plural(k.incidents_unmapped, 'open incident has', 'open incidents have') + ' no map location, so ' + (k.incidents_unmapped === 1 ? 'it is' : 'they are') + ' not on the map.'"></span>
                        </p>
                    </x-ui.card>

                    <x-ui.card class="flex flex-col xl:col-span-2">
                        <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 mb-4">
                            <h3 class="text-lg font-extrabold text-ink">Response pipeline</h3>
                            <span class="text-[12.5px] font-semibold text-ink-muted">Where each incident is now</span>
                        </div>
                        <x-ui.clay-bars rows="pipelineRows" empty="No incidents in progress." />
                        <a href="{{ route('admin.sakuna.incidents') }}" class="mt-5 inline-flex items-center gap-1 text-[13.5px] font-bold text-brand-600 hover:text-brand-700">Open the incidents<i data-lucide="arrow-right" class="w-4 h-4"></i></a>
                    </x-ui.card>
                </div>

                <div class="grid grid-cols-1 xl:grid-cols-5 gap-5">
                    <x-ui.card x-show="has('incidents_open')" ::class="has('alerts_live') ? 'xl:col-span-3' : 'xl:col-span-5'">
                        <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 mb-2">
                            <h3 class="text-lg font-extrabold text-ink">Incident queue</h3>
                            <a href="{{ route('admin.sakuna.incidents') }}" class="shrink-0 whitespace-nowrap text-[13.5px] font-bold text-brand-600 hover:text-brand-700">View All</a>
                        </div>
                        <div class="overflow-x-auto">
                            <table class="w-full text-sm" x-show="queue.length">
                                <caption class="sr-only">Open incidents, most recently updated first</caption>
                                <thead>
                                    <tr class="text-left text-[11.5px] font-bold uppercase tracking-[.06em] text-ink-muted">
                                        <th class="py-2 pr-3">Reference</th><th class="py-2 px-2">Type</th><th class="py-2 px-2 hidden sm:table-cell">Barangay</th>
                                        <th class="py-2 px-2">Stage</th><th class="py-2 pl-2 text-right whitespace-nowrap hidden sm:table-cell">Updated</th>
                                    </tr>
                                </thead>
                                <tbody class="divide-y divide-brand-600/[.08]">
                                    <template x-for="r in queue" :key="r.ref">
                                        <tr>
                                            <td class="py-2.5 pr-3"><a :href="'{{ route('admin.sakuna.incidents') }}?ref=' + encodeURIComponent(r.ref)" class="font-mono text-[12.5px] font-bold text-brand-600 hover:underline whitespace-nowrap" x-text="r.ref"></a></td>
                                            <td class="py-2.5 px-2 text-ink-body" x-text="r.type"></td>
                                            <td class="py-2.5 px-2 text-ink-muted hidden sm:table-cell" x-text="r.barangay"></td>
                                            <td class="py-2.5 px-2"><span class="inline-flex items-center rounded-full px-2.5 py-0.5 text-[12px] font-bold whitespace-nowrap" :class="phase(r.status).pill" x-text="phase(r.status).label"></span></td>
                                            <td class="py-2.5 pl-2 text-right text-ink-muted whitespace-nowrap tabular-nums hidden sm:table-cell" x-text="ago(r.updated_at)"></td>
                                        </tr>
                                    </template>
                                </tbody>
                            </table>
                            <p x-show="!queue.length" class="py-6 text-center text-sm text-ink-muted">No open incidents.</p>
                        </div>
                    </x-ui.card>
                    <x-admin.dashboards.alerts rows="alerts" title="Public advisories" x-show="lists.alerts" ::class="has('incidents_open') ? 'xl:col-span-2' : 'xl:col-span-5'" />
                </div>

                {{-- Two columns that each fill (UI check, 1 Dec): the trend over the
                     field feed, the type and barangay breakdowns beside them. --}}
                <div class="grid grid-cols-1 xl:grid-cols-5 gap-5">
                    <div class="xl:col-span-3 flex flex-col gap-5">
                        <x-ui.card class="flex flex-col" x-show="has('incidents_open')">
                            <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 mb-3">
                                <h3 class="text-lg font-extrabold text-ink">Incidents over time</h3>
                                <span class="text-[12.5px] font-semibold text-ink-muted" x-text="(charts.trend || []).length > 62 ? 'By week' : 'By day'"></span>
                            </div>
                            <x-ui.clay-trend class="flex-1 flex flex-col justify-center" data="trend" label="Incidents reported in each day or week of the period" />
                        </x-ui.card>
                        <x-ui.card class="flex flex-col flex-1" x-show="lists.feed">
                            <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 mb-1">
                                <h3 class="text-lg font-extrabold text-ink">Latest from the field</h3>
                                <a href="{{ route('admin.sakuna.incidents') }}" class="shrink-0 whitespace-nowrap text-[13.5px] font-bold text-brand-600 hover:text-brand-700">View All</a>
                            </div>
                            <div class="flex-1 flex flex-col justify-between">
                                <template x-for="(f, i) in feed.slice(0, 6)" :key="i">
                                    <a :href="'{{ route('admin.sakuna.incidents') }}?ref=' + encodeURIComponent(f.incident || '')" class="flex items-start gap-3 px-1 py-3 hover:bg-white/40 rounded-xl" :class="i && 'border-t border-brand-600/[.09]'">
                                        <span class="w-[38px] h-[38px] rounded-full bg-rose-50 text-rose-600 grid place-items-center shrink-0"><i data-lucide="radio" class="w-[17px] h-[17px]"></i></span>
                                        <span class="min-w-0">
                                            <span class="block text-sm leading-snug"><span class="font-mono font-bold text-ink" x-text="f.incident"></span><span class="text-ink-muted"> · </span><span class="font-semibold text-ink-muted" x-text="feedText(f)"></span></span>
                                            <span x-show="f.note" class="block text-[12.5px] text-ink-body break-words" x-text="f.note"></span>
                                            <span class="block text-[11.5px] text-ink-faint mt-0.5" x-text="f.at ? new Date(f.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''"></span>
                                        </span>
                                    </a>
                                </template>
                                <p x-show="!feed.length" class="py-6 text-center text-sm text-ink-muted">Nothing new from the field.</p>
                            </div>
                        </x-ui.card>
                    </div>
                    <div class="xl:col-span-2 flex flex-col gap-5">
                        <x-ui.card class="flex flex-col" x-show="has('incidents_open')">
                            <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 mb-4">
                                <h3 class="text-lg font-extrabold text-ink">Incidents by type</h3>
                                <span class="text-[12.5px] font-semibold text-ink-muted" x-text="plural(k.incidents_in_period, 'report', 'reports') + ' in the period'"></span>
                            </div>
                            <x-ui.clay-donut rows="typeRows" total-label="Incidents" empty="No incidents reported in this period." />
                        </x-ui.card>
                        <x-ui.card class="flex flex-col flex-1" x-show="charts.by_barangay">
                            <h3 class="text-lg font-extrabold text-ink mb-4">Incidents by barangay</h3>
                            <x-ui.clay-bars rows="barangayRows.slice(0, 6)" tone="rose" empty="No incidents reported in this period." />
                        </x-ui.card>
                    </div>
                </div>
            </div>

            {{-- ───────────── Evacuation and relief ───────────── --}}
            <div x-show="activeSection === 'relief'" x-cloak class="flex flex-col gap-[22px]">
                <div class="grid gap-4 grid-cols-2 sm:grid-cols-[repeat(auto-fit,minmax(170px,1fr))]">
                    <div x-show="has('centers_open')"><x-ui.stat-card layout="compact" class="h-full" :href="route('admin.sakuna.evacuation-centers')" label="Open centres" valueBind="num(k.centers_open)" icon="building-2" color="brand" sublabel="Open now" :delay="0" /></div>
                    <div x-show="has('families_sheltered')"><x-ui.stat-card layout="compact" class="h-full" :href="route('admin.sakuna.evacuees')" label="Families sheltered" valueBind="num(k.families_sheltered)" icon="users-round" color="deep" sublabel="Inside now" :delay="40" /></div>
                    <div x-show="has('individuals_sheltered')"><x-ui.stat-card layout="compact" class="h-full" :href="route('admin.sakuna.evacuees')" label="Individuals sheltered" valueBind="num(k.individuals_sheltered)" icon="user" color="light" sublabel="Inside now" :delay="80" /></div>
                    <div x-show="has('relief_released')"><x-ui.stat-card layout="compact" class="h-full" :href="route('admin.sakuna.relief')" label="Relief released" valueBind="num(k.relief_released)" icon="package-check" color="gold" sublabelBind="num(k.relief_to_release) + ' still to release'" :delay="120" /></div>
                    <div x-show="has('damage_reports')"><x-ui.stat-card layout="compact" class="h-full" :href="route('admin.sakuna.damage-assessment')" label="Damage reports" valueBind="num(k.damage_reports)" icon="clipboard-list" color="slate" sublabelBind="pesoTile(k.damage_cost) + ' estimated'" :delay="160" /></div>
                </div>

                {{-- Two columns that each fill (UI check, 1 Dec): occupancy over
                     relief by barangay; the families' needs over the reports. --}}
                <div class="grid grid-cols-1 xl:grid-cols-5 gap-5">
                    <div x-show="has('centers_open') || has('relief_released')" class="flex flex-col gap-5" :class="(needs || operationalReports.length) ? 'xl:col-span-3' : 'xl:col-span-5'">
                        <x-ui.card class="flex flex-col" x-show="has('centers_open')">
                            <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 mb-4">
                                <h3 class="text-lg font-extrabold text-ink">Evacuation centre occupancy</h3>
                                <span class="text-[12.5px] font-semibold text-ink-muted">Persons inside / capacity</span>
                            </div>
                            <x-ui.clay-bars rows="occupancyRows" empty="No evacuation centre is open." />
                            <div x-show="occupancyRows.length" class="mt-4 pt-3 border-t border-brand-600/[.08] flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[13px]">
                                <span class="text-ink-body">Total sheltered: <span class="font-extrabold text-ink tabular-nums" x-text="num(k.individuals_sheltered)"></span> <span x-text="k.individuals_sheltered === 1 ? 'person' : 'persons'"></span></span>
                                <span class="flex items-center gap-3 text-[12px] font-semibold text-ink-muted"><span class="flex items-center gap-1.5"><span class="w-2 h-2 rounded-full bg-orange-500"></span>80% full or more</span><span class="flex items-center gap-1.5"><span class="w-2 h-2 rounded-full bg-rose-500"></span>Over capacity</span></span>
                            </div>
                        </x-ui.card>

                        <x-ui.card x-show="has('relief_released')" class="flex flex-col flex-1">
                            <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 mb-4">
                                <h3 class="text-lg font-extrabold text-ink">Relief by barangay</h3>
                                <span class="text-[12.5px] font-semibold text-ink-muted" x-text="num(k.relief_released) + ' released in the period'"></span>
                            </div>
                            <x-ui.clay-bars rows="reliefRows" tone="brand" empty="No relief recorded in this period." />
                        </x-ui.card>

                    </div>
                    <div x-show="needs || operationalReports.length" class="flex flex-col gap-5" :class="(has('centers_open') || has('relief_released')) ? 'xl:col-span-2' : 'xl:col-span-5'">
                        <x-ui.card class="flex flex-col" x-show="needs">
                            <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 mb-1">
                                <h3 class="text-lg font-extrabold text-ink">Family support needs</h3>
                                <span class="text-[12.5px] font-semibold text-ink-muted" x-text="needs ? plural(needs.persons, 'evacuee', 'evacuees') : ''"></span>
                            </div>
                            <p class="text-[12px] text-ink-muted mb-4">Recorded at check-in during the period. A person can count in more than one row.</p>
                            <x-ui.clay-bars rows="needsRows" empty="No support needs recorded in this period." />
                        </x-ui.card>
                        <x-ui.card x-show="operationalReports.length" class="flex-1">
                            <h3 class="text-lg font-extrabold text-ink mb-1">Operational reports</h3>
                            <p class="text-[12.5px] text-ink-muted mb-3">The records behind these figures, ready to review and print.</p>
                            <ul class="divide-y divide-brand-600/[.08]">
                                <template x-for="r in operationalReports" :key="r.key">
                                    <li class="flex items-center gap-3 py-3">
                                        <span class="w-9 h-9 rounded-xl grid place-items-center shrink-0 bg-brand-50 text-brand-600"><i :data-lucide="r.icon" class="w-[18px] h-[18px]"></i></span>
                                        <span class="min-w-0 flex-1">
                                            <span class="block text-[14px] font-bold text-ink" x-text="r.title"></span>
                                            <span class="block text-[12px] text-ink-muted" x-text="r.desc"></span>
                                        </span>
                                        <a :href="r.href" class="shrink-0 inline-flex items-center rounded-xl px-3 py-1.5 text-[12.5px] font-bold text-brand-600 bg-brand-50 hover:bg-brand-100 transition-colors" :aria-label="'View ' + r.title">View</a>
                                    </li>
                                </template>
                            </ul>
                        </x-ui.card>
                    </div>
                </div>

                <x-ui.card class="flex flex-col" x-show="(charts.damage_by_sector || []).length">
                    <div class="flex flex-wrap items-center justify-between gap-2 mb-4">
                        <h3 class="text-lg font-extrabold text-ink">Damage by sector</h3>
                        <span class="text-[12.5px] font-semibold text-ink-muted">Estimated cost of the reports in the period</span>
                    </div>
                    <x-ui.clay-bars rows="sectorRows" tone="gold" :columns="true" />
                </x-ui.card>
            </div>

            {{-- What waits on this account and its recent activity, under either half. --}}
            <div class="grid gap-5 grid-cols-[repeat(auto-fit,minmax(300px,1fr))]">
                <x-admin.dashboards.action-list />
                <x-admin.dashboards.activity />
            </div>
        </div>
    </template>
</div>
