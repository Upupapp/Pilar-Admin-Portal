{{-- One barangay's dashboard (owner, 2026-10-14): its residents and how well
     they are recorded, the certificates it issued and the fees collected, the
     assistance its residents received from every office, Sakuna, and its
     printed reports. GET /admin/dashboard/barangay; a barangay account sees
     its own barangay only. Each part shows only to an account that may read
     its module. Inside the Dashboard page's dashboardHost. --}}
<div x-data="brgyDashboard()" class="flex flex-col gap-[22px]"
    x-effect="$dispatch('dashboard-download-ready', !!(summary && data))"
    @dashboard-download.window="summary && data && print('brgy_summary')">

    <div class="surface-glass rounded-[22px] px-4 py-4 sm:px-5 flex flex-col gap-3">
        <div class="flex flex-wrap items-start justify-between gap-3">
            <div class="min-w-0">
                <p class="text-[11.5px] font-bold uppercase tracking-[.08em] text-ink-muted">Barangay dashboard</p>
                <h3 class="text-xl font-extrabold text-ink leading-tight" x-text="'Barangay ' + (barangay || '')"></h3>
            </div>
            <div x-show="choosesBarangay" class="flex items-center gap-2.5">
                <label class="text-[11.5px] font-bold uppercase tracking-[.08em] text-ink-muted" for="brgy-pick">Barangay</label>
                <select id="brgy-pick" x-model="barangay" @change="load()" class="text-xs rounded-2xl py-2 px-3 border-0 surface-pressed-sm focus:bg-white/90 focus:ring-4 focus:ring-brand-100 outline-none">
                    <template x-for="b in subjects.barangays" :key="b">
                        <option :value="b" x-text="'Brgy. ' + b" :selected="b === barangay"></option>
                    </template>
                </select>
            </div>
        </div>
        <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="flex flex-wrap items-center gap-2.5">
                <span class="text-[11.5px] font-bold uppercase tracking-[.08em] text-ink-muted">Period</span>
                <x-admin.dashboards.period-picker />
            </div>
            {{-- The Barangay Summary Report (this dashboard on paper, 2026-10-28)
                 is the Download Report button on the tabs row (redesign 2026-12). --}}
            <p class="text-[12.5px] font-semibold text-ink-muted" x-show="data" x-text="data ? 'Period: ' + data.period.label : ''"></p>
        </div>
    </div>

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

            {{-- The barangay's own account (the Barangay Secretary, 18 Nov): what
                 waits on the barangay hall first. Municipal accounts keep the
                 overview of the barangay. --}}
            <div x-show="own" class="grid gap-4 grid-cols-2 sm:grid-cols-3 xl:grid-cols-[repeat(auto-fit,minmax(140px,1fr))]">
                <div x-show="docs"><x-ui.stat-card layout="compact" class="h-full" :href="route('admin.document-requests') . '?open=1'" label="Certificates to act on" valueBind="num(docs && docs.needs_action)" icon="inbox" color="orange" sublabelBind="docs ? num(docs.open) + ' open in all' : ''" :delay="0" /></div>
                <div x-show="docs"><x-ui.stat-card layout="compact" class="h-full" :href="route('admin.document-requests')" label="Certificates released" valueBind="num(docs && docs.released)" icon="file-text" color="light" sublabelBind="docs ? num(docs.received) + ' filed in the period' : ''" :delay="40" /></div>
                <div x-show="docs"><x-ui.stat-card layout="compact" class="h-full" label="Fees collected" valueBind="pesoTile(docs ? docs.fees_collected + docs.fees_from_office_records : 0)" icon="wallet" color="gold" sublabelBind="docs ? plural(docs.receipts, 'receipt', 'receipts') + (docs.fees_from_office_records ? ' · ' + pesoTile(docs.fees_from_office_records) + ' from the logbook' : '') : ''" :delay="80" /></div>
                <div x-show="people"><x-ui.stat-card layout="compact" class="h-full" :href="route('admin.constituents') . '?tab=citizen-verification'" label="Accounts to verify" valueBind="num(people && people.accounts_to_verify)" icon="user-round-check" color="purple" sublabelBind="people ? plural(people.profiles_to_review, 'profile', 'profiles') + ' to review' : ''" :delay="120" /></div>
                <div x-show="inboxReady"><x-ui.stat-card layout="compact" class="h-full" :href="route('admin.appointments')" label="Appointments today" valueBind="num(inboxCount('appointments_today'))" icon="calendar-check" color="deep" sublabel="At the barangay hall" :delay="160" /></div>
                <div x-show="people"><x-ui.stat-card layout="compact" class="h-full" :href="route('admin.constituents')" label="Registered residents" valueBind="num(people && people.residents)" icon="users" color="brand" sublabelBind="people ? plural(people.households, 'household', 'households') + (people.profiling_pct !== null ? ' · ' + people.profiling_pct + '% profiled' : '') : ''" :delay="200" /></div>
            </div>

            <div x-show="!own" class="grid gap-4 grid-cols-2 sm:grid-cols-3 xl:grid-cols-[repeat(auto-fit,minmax(140px,1fr))]">
                <div x-show="people"><x-ui.stat-card layout="compact" class="h-full" label="Residents" valueBind="num(people && people.residents)" icon="users" color="brand" sublabelBind="people ? num(people.households) + ' households · ' + num(people.families) + ' families' : ''" :delay="0" /></div>
                <div x-show="people"><x-ui.stat-card layout="compact" class="h-full" label="Profiled" valueBind="people && people.profiling_pct !== null ? people.profiling_pct + '%' : '—'" icon="user-round-search" color="green" sublabelBind="people ? num(people.verified) + ' records verified' : ''" :delay="40" /></div>
                <div x-show="docs"><x-ui.stat-card layout="compact" class="h-full" label="Certificates released" valueBind="num(docs && docs.released)" icon="file-text" color="light" sublabelBind="docs ? num(docs.open) + ' still open · ' + num(docs.needs_action) + (docs.needs_action === 1 ? ' needs' : ' need') + ' action' : ''" :delay="80" /></div>
                <div x-show="docs"><x-ui.stat-card layout="compact" class="h-full" label="Fees collected" valueBind="pesoTile(docs ? docs.fees_collected + docs.fees_from_office_records : 0)" icon="wallet" color="gold" sublabelBind="docs ? plural(docs.receipts, 'receipt', 'receipts') + (docs.fees_from_office_records ? ' · ' + peso(docs.fees_from_office_records) + ' from the logbook' : '') : ''" :delay="120" /></div>
                <div x-show="aid"><x-ui.stat-card layout="compact" class="h-full" label="Residents helped" valueBind="num(aid && aid.people)" icon="hand-heart" color="deep" sublabelBind="aid ? plural(aid.served, 'case', 'cases') + ' · ' + pesoTile(aid.amount_released) : ''" :delay="160" /></div>
                <div x-show="people"><x-ui.stat-card layout="compact" class="h-full" label="To verify" valueBind="num(people ? people.accounts_to_verify + people.profiles_to_review : 0)" icon="user-round-check" color="orange" sublabelBind="people ? plural(people.accounts_to_verify, 'account', 'accounts') + ' · ' + plural(people.profiles_to_review, 'profile', 'profiles') : ''" :delay="200" /></div>
                <div x-show="sakuna"><x-ui.stat-card layout="compact" class="h-full" label="Active incidents" valueBind="num(sakuna && sakuna.active_incidents)" icon="triangle-alert" color="red" sublabelBind="sakuna ? num(sakuna.families_sheltered) + ' families sheltered' : ''" :delay="240" /></div>
            </div>

            {{-- The redesign (2026-12): the barangay at a glance on a dark card
                 with its photo, beside where its certificate requests stand and
                 who lives there. --}}
            <div class="grid grid-cols-1 xl:grid-cols-12 gap-[18px]">
                <section aria-label="Barangay at a glance" class="xl:col-span-5 relative isolate overflow-hidden rounded-[26px] min-h-[420px] p-6 flex flex-col gap-6 text-white shadow-[0_18px_40px_-18px_rgb(0_27_68/.55)]">
                    <img src="{{ asset('images/pilar/pilar-mayon-road.jpg') }}" alt="" aria-hidden="true" class="absolute inset-0 -z-20 w-full h-full object-cover">
                    <div aria-hidden="true" class="absolute inset-0 -z-10 bg-[linear-gradient(180deg,rgb(0_27_68/.94)_0%,rgb(0_27_68/.84)_45%,rgb(0_27_68/.62)_100%)]"></div>
                    <div class="flex items-center gap-4">
                        <img src="{{ asset('images/pilar/pilar-seal-128.png') }}" alt="" class="w-14 h-14 rounded-full ring-2 ring-gold-400 bg-white shrink-0">
                        <div class="min-w-0">
                            <p class="text-[11.5px] font-bold uppercase tracking-[.12em] text-gold-400">Barangay dashboard</p>
                            <h3 class="font-display text-[30px] font-semibold leading-tight truncate" x-text="'Brgy. ' + (barangay || '')"></h3>
                            <p class="text-[13.5px] text-white/80">Municipality of Pilar, Sorsogon</p>
                        </div>
                    </div>
                    <div class="flex flex-wrap items-center gap-5">
                        <div x-show="people && people.profiling_pct !== null" class="relative w-[112px] h-[112px] shrink-0" role="img" :aria-label="(people ? people.profiling_pct : 0) + '% of residents profiled'">
                            <svg viewBox="0 0 112 112" class="w-full h-full -rotate-90" aria-hidden="true">
                                <circle cx="56" cy="56" r="47" fill="none" stroke="rgb(255 255 255 / .14)" stroke-width="11"></circle>
                                <circle cx="56" cy="56" r="47" fill="none" stroke="#f7b733" stroke-width="11" stroke-linecap="round" stroke-dasharray="295.3" :stroke-dashoffset="295.3 * (1 - Math.min(100, Math.max(0, people ? people.profiling_pct : 0)) / 100)" class="transition-[stroke-dashoffset] duration-[800ms] ease-standard"></circle>
                            </svg>
                            <div class="absolute inset-0 grid place-content-center text-center">
                                <p class="text-[26px] font-extrabold leading-none tabular-nums" x-text="(people ? people.profiling_pct : 0) + '%'"></p>
                                <p class="mt-1 text-[11.5px] text-white/75">profiled</p>
                            </div>
                        </div>
                        <div class="flex-1 min-w-[220px] grid grid-cols-2 gap-2.5">
                            <div x-show="people" class="rounded-2xl bg-white/[.08] border border-white/15 px-3.5 py-2.5">
                                <p class="text-[12px] text-white/75">Residents</p>
                                <p class="text-[22px] font-extrabold leading-tight tabular-nums" x-text="num(people && people.residents)"></p>
                            </div>
                            <div x-show="people" class="rounded-2xl bg-white/[.08] border border-white/15 px-3.5 py-2.5">
                                <p class="text-[12px] text-white/75">Households</p>
                                <p class="text-[22px] font-extrabold leading-tight tabular-nums" x-text="num(people && people.households)"></p>
                            </div>
                            <div x-show="aid" class="rounded-2xl bg-white/[.08] border border-white/15 px-3.5 py-2.5">
                                <p class="text-[12px] text-white/75">Residents helped</p>
                                <p class="text-[22px] font-extrabold leading-tight tabular-nums" x-text="num(aid && aid.people)"></p>
                            </div>
                            <div x-show="sakuna" class="rounded-2xl px-3.5 py-2.5 border" :class="sakuna && sakuna.active_incidents ? 'bg-rose-500/20 border-rose-300/30' : 'bg-white/[.08] border-white/15'">
                                <p class="text-[12px] text-white/75">Active incidents</p>
                                <p class="text-[22px] font-extrabold leading-tight tabular-nums" x-text="num(sakuna && sakuna.active_incidents)"></p>
                            </div>
                        </div>
                    </div>
                    <p class="mt-auto text-[12.5px] leading-relaxed text-white/80">Reports from this view are prepared by the Barangay Secretary and approved by the Punong Barangay.</p>
                </section>

                <div class="xl:col-span-7 flex flex-col gap-[18px]">
                    {{-- Where the barangay's certificate requests stand; orange where they wait on the barangay. --}}
                    <x-ui.card class="flex flex-col gap-3" x-show="docs && docs.pipeline">
                        <div class="flex flex-wrap items-start justify-between gap-2">
                            <div>
                                <h3 class="text-lg font-extrabold text-ink">Certificate requests by stage</h3>
                                <p class="text-[13px] text-ink-muted" x-text="docs ? num(docs.open) + ' open · ' + num(docs.needs_action) + ' waiting on the barangay' : ''"></p>
                            </div>
                            <a href="{{ route('admin.document-requests') }}?open=1" class="shrink-0 whitespace-nowrap text-[13.5px] font-bold text-brand-600 hover:text-brand-700">View Details</a>
                        </div>
                        <div x-show="stages.length" role="img" :aria-label="stages.map((r) => r.label + ' ' + r.value).join(', ')" class="flex gap-[3px] h-3 rounded-full overflow-hidden">
                            <template x-for="r in stages" :key="r.key">
                                <div :style="'flex:' + r.value" :class="r.tone === 'orange' ? 'bg-orange-500' : 'bg-brand-500'"></div>
                            </template>
                        </div>
                        <x-ui.clay-bars rows="stages" empty="No open certificate requests." />
                    </x-ui.card>

                    <div class="flex-1 grid gap-[18px] md:grid-cols-2">
                        {{-- Residents (redesign 2026-12): sex as one split bar, age groups
                             as bars and the sectors as chips. --}}
                        <x-ui.card class="flex flex-col gap-3.5" x-show="people">
                            <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                                <h3 class="text-lg font-extrabold text-ink">Residents</h3>
                                <span class="inline-flex items-center min-h-6 px-2.5 rounded-full surface-pressed-sm text-xs font-semibold text-ink-body" x-text="people ? num(people.residents) + ' active' : ''"></span>
                            </div>
                            <div x-show="residentsDemo.sex.length" role="img" :aria-label="residentsDemo.sex.map((r) => r.label + ' ' + r.value).join(', ')" class="flex gap-[3px] h-7 rounded-full overflow-hidden text-[12px] font-bold text-white">
                                <template x-for="r in residentsDemo.sex" :key="r.label">
                                    <div class="min-w-[44px] flex items-center px-2.5 whitespace-nowrap overflow-hidden" :style="'flex:' + r.value + ';background:' + r.color" x-text="r.label.charAt(0) + ' ' + num(r.value)"></div>
                                </template>
                            </div>
                            <p x-show="!residentsDemo.sex.length" class="py-3 text-center text-sm text-ink-muted">No residents on record yet.</p>
                            <p class="text-[11.5px] font-bold uppercase tracking-[.07em] text-ink-muted">Age group</p>
                            <x-ui.clay-bars rows="residentsDemo.ages" tone="brand" />
                            <p class="text-[11.5px] text-ink-faint" x-show="residentsDemo.unknownAge" x-text="plural(residentsDemo.unknownAge, 'resident', 'residents') + ' with no birth date on record'"></p>
                            <div x-show="residentsDemo.sectors.some((r) => r.value)" class="flex flex-wrap gap-1.5">
                                <template x-for="r in residentsDemo.sectors.filter((r) => r.value)" :key="r.label">
                                    <span class="inline-flex items-center rounded-full bg-brand-50 border border-brand-100 px-2.5 py-1 text-[12px] font-semibold text-brand-700" x-text="r.label + ' ' + num(r.value)"></span>
                                </template>
                            </div>
                        </x-ui.card>

                        <x-ui.card class="flex flex-col" x-show="aid">
                            <h3 class="text-lg font-extrabold text-ink">Assistance received</h3>
                            <p class="text-[12.5px] text-ink-muted mb-2">From every office, for residents of this barangay.</p>
                            <div class="flex-1 flex flex-col divide-y divide-brand-600/[.08]">
                                <template x-for="p in (aid ? aid.by_program : []).slice(0, 5)" :key="p.program">
                                    <div class="flex-1 flex items-center justify-between gap-3 py-2.5">
                                        <div class="min-w-0">
                                            <p class="text-[14px] font-bold text-ink truncate" x-text="p.program"></p>
                                            <p class="text-[12px] text-ink-muted tabular-nums" x-text="Number(p.amount_released) ? peso(p.amount_released) : p.office"></p>
                                        </div>
                                        <p class="text-[15px] font-extrabold text-ink tabular-nums shrink-0" x-text="p.served"></p>
                                    </div>
                                </template>
                                <div x-show="aid && !aid.by_program.length" class="flex-1 grid place-content-center py-6 text-center text-sm text-ink-muted">No assistance completed in this period.</div>
                            </div>
                        </x-ui.card>
                    </div>
                </div>
            </div>

            <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-12 gap-[18px]">
                <x-ui.card class="xl:col-span-4 flex flex-col gap-2.5" x-show="people">
                    <h3 class="text-lg font-extrabold text-ink">Records to look after</h3>
                    <div class="flex-1 flex flex-col gap-2">
                        <template x-for="r in [
                            { key: 'accounts', label: 'Portal accounts waiting for verification', value: people ? people.accounts_to_verify : 0, icon: 'user-round-check', tone: 'bg-violet-100 text-violet-700' },
                            { key: 'profiles', label: 'Resident profiles waiting for review', value: people ? people.profiles_to_review : 0, icon: 'user-round-search', tone: 'bg-brand-100 text-brand-700' },
                            { key: 'dq', label: 'Data quality issues open', value: people ? people.data_quality_open : 0, icon: 'triangle-alert', tone: 'bg-rose-100 text-rose-700' },
                            { key: 'new', label: 'Accounts registered in the period', value: people ? people.accounts_registered_in_period : 0, icon: 'user-plus', tone: 'bg-teal-100 text-teal-700' },
                        ]" :key="r.key">
                            <div class="flex-1 flex items-center gap-3 px-3 py-2.5 rounded-2xl bg-white/60 border border-white/90">
                                <span class="w-9 h-9 rounded-xl grid place-items-center shrink-0" :class="r.tone"><i :data-lucide="r.icon" class="w-[18px] h-[18px]"></i></span>
                                <span class="flex-1 min-w-0 text-[13.5px] font-semibold text-ink leading-snug" x-text="r.label"></span>
                                <span class="text-[18px] font-extrabold text-ink tabular-nums" x-text="num(r.value)"></span>
                            </div>
                        </template>
                        <div class="rounded-2xl surface-pressed-sm px-3.5 py-3">
                            <div class="flex items-center justify-between gap-3 text-[13.5px]">
                                <span class="font-bold text-ink">Households profiled</span>
                                <span class="font-semibold text-ink-body tabular-nums" x-text="people && people.households_profiled_pct !== null ? people.households_profiled_pct + '%' : '—'"></span>
                            </div>
                            <div class="mt-2 h-2 rounded-full bg-white overflow-hidden"><div class="h-full rounded-full bg-gradient-to-r from-emerald-400 to-emerald-600" :style="'width:' + Math.min(100, (people && people.households_profiled_pct) || 0) + '%'"></div></div>
                        </div>
                    </div>
                </x-ui.card>

                <x-ui.card class="xl:col-span-4 flex flex-col gap-3" x-show="trend.series.length">
                    <div>
                        <h3 class="text-lg font-extrabold text-ink">Twelve months</h3>
                        <p class="mt-1 flex items-center gap-3 text-[13px] font-semibold text-ink-body">
                            <span x-show="data.trend && data.trend.documents" class="flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-[3px] bg-[#14b8a6]"></span>Certificates</span>
                            <span x-show="data.trend && data.trend.assistance" class="flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-[3px] bg-[#f59e0b]"></span>Assistance</span>
                        </p>
                    </div>
                    <x-ui.clay-columns class="min-h-[300px]" data="trendColumns" :initials="true" label="Certificates released and assistance completed in each of the last twelve months" />
                </x-ui.card>

                <x-ui.card class="xl:col-span-4 flex flex-col" x-show="docs">
                    <h3 class="text-lg font-extrabold text-ink mb-4">Certificates released</h3>
                    <x-ui.clay-bars rows="docRows.slice(0, 6)" tone="teal" empty="No certificates released in this period." />
                </x-ui.card>
            </div>

            {{-- The barangay's own account: what waits on the hall and what it did last. --}}
            <div x-show="isHome" class="grid grid-cols-1 xl:grid-cols-2 gap-[18px]">
                <div class="fit-row flex flex-col">
                    <x-admin.dashboards.action-list x-show="isHome" />
                </div>
                <x-admin.dashboards.activity x-show="isHome" />
            </div>

            <x-ui.card x-show="reports().length" x-cloak>
                <div class="flex flex-wrap items-center justify-between gap-2 mb-1">
                    <h3 class="text-lg font-extrabold text-ink">Printable reports</h3>
                    <span class="text-[12.5px] font-semibold text-ink-muted" x-text="'Brgy. ' + barangay + ' · ' + data.period.label"></span>
                </div>
                <p class="text-[13px] text-ink-muted mb-4">Ready to print in the LGU's report format: prepared by the Barangay Secretary, approved by the Punong Barangay.</p>
                <div class="flex flex-wrap gap-3">
                    <template x-for="r in reports()" :key="r.key">
                        <button type="button" @click="print(r.key)" class="group grow basis-[300px] flex items-start text-left rounded-[18px] bg-white/60 border border-white/80 px-4 py-3.5 shadow-glass-sm hover:-translate-y-0.5 transition-transform duration-200">
                            <span class="flex items-start gap-3">
                                <span class="w-10 h-10 rounded-xl grid place-items-center shrink-0 bg-brand-50 text-brand-600"><i :data-lucide="info(r.key).icon" class="w-5 h-5"></i></span>
                                <span class="min-w-0">
                                    <span class="block text-[14px] font-bold text-ink" x-text="r.title"></span>
                                    <span class="block text-[12px] text-ink-muted mt-0.5" x-text="info(r.key).desc"></span>
                                    <span class="block text-[11.5px] font-semibold mt-1.5 text-brand-600">Preview and print</span>
                                </span>
                            </span>
                        </button>
                    </template>
                </div>
            </x-ui.card>
        </div>
    </template>
</div>
