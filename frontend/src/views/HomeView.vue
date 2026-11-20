<script setup lang="ts">
import { businessModules, preloadBusinessPage } from '../businessModules';
import { adminModules } from '../adminModules';
import { user } from '../api/http';
import BusinessIcon from '../components/BusinessIcon.vue';
</script>
<template>
  <div class="business-home">
    <header class="home-heading">
      <div class="hero-copy">
        <h1>業務メニュー</h1>
      </div>
      <svg class="hero-art" viewBox="0 0 360 210" fill="none" aria-hidden="true">
        <circle cx="212" cy="102" r="88" fill="#edf1f7" />
        <circle cx="212" cy="102" r="67" stroke="#d9e2ef" stroke-dasharray="3 7" />
        <path d="M56 158h236M80 174h226" stroke="#dce4ef" stroke-linecap="round" />
        <path d="m100 133 20 26h133l29-35-80 8-25-9z" fill="#2c4468" />
        <path d="m106 141 15 19h132l17-19" fill="#3b5c87" />
        <rect x="126" y="98" width="58" height="34" rx="3" fill="#b3c7e1" />
        <path d="M137 103v24m12-24v24m12-24v24m12-24v24" stroke="#8da9ce" />
        <rect x="185" y="98" width="58" height="34" rx="3" fill="#7c9ecb" />
        <path d="M196 103v24m12-24v24m12-24v24m12-24v24" stroke="#5c7fae" />
        <rect x="157" y="65" width="57" height="31" rx="3" fill="#d5e0ef" />
        <path d="M168 70v21m12-21v21m12-21v21m12-21v21" stroke="#b0c5df" />
        <path d="M109 132V98h15v34M113 92h7v6" stroke="#2c4468" stroke-width="3" stroke-linejoin="round" />
        <path d="M117 92V81" stroke="#2c4468" stroke-width="2" />
        <path
          d="M104 163c9-6 17-6 26 0s17 6 26 0 17-6 26 0 17 6 26 0 17-6 26 0 17 6 26 0"
          stroke="#8aa5c8"
          stroke-width="2"
          stroke-linecap="round"
        />
        <path d="M67 113c-3-31 22-63 59-71M237 53c29 8 48 27 58 49" stroke="#93accf" stroke-dasharray="4 5" />
        <circle cx="67" cy="114" r="5" fill="#fff" stroke="#809ec8" stroke-width="2" />
        <circle cx="296" cy="105" r="5" fill="#fff" stroke="#809ec8" stroke-width="2" />
        <path d="m126 41-7-3 3 8z" fill="#809ec8" />
        <rect x="263" y="33" width="35" height="35" rx="11" fill="#fff" />
        <path d="m272 49 6 5 10-11" stroke="#6b87b1" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
    </header>
    <nav class="business-cards" aria-label="業務メニュー">
      <router-link
        v-for="module in businessModules"
        :key="module.path"
        :to="module.path"
        @pointerenter="preloadBusinessPage(module.path)"
        @focus="preloadBusinessPage(module.path)"
        class="business-card"
        :class="'module-' + module.number"
      >
        <div class="card-top">
          <span class="business-icon"><BusinessIcon :kind="module.number" /></span
          ><span class="business-number" aria-hidden="true">{{ module.number }}</span>
        </div>
        <div class="card-copy">
          <h2>{{ module.title }}</h2>
          <p>{{ module.description }}</p>
        </div>
        <div class="card-bottom">
          <span class="business-open"
            >開く
            <span class="business-arrow" aria-hidden="true"
              ><svg viewBox="0 0 20 20" fill="none">
                <path
                  d="M4 10h11m-4-4 4 4-4 4"
                  stroke="currentColor"
                  stroke-width="1.5"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                /></svg></span
          ></span>
        </div>
      </router-link>
    </nav>
    <section v-if="user?.roles.includes('ROLE_ADMIN')" class="home-management">
      <h2>システム管理</h2>
      <nav class="management-cards" aria-label="システム管理">
        <router-link v-for="item in adminModules" :key="item.path" :to="item.path" class="management-card"
          ><span class="management-icon"><BusinessIcon :kind="item.kind" /></span>
          <div>
            <h3>{{ item.title }}</h3>
            <p>{{ item.description }}</p>
          </div>
          <span class="management-arrow" aria-hidden="true">›</span></router-link
        >
      </nav>
    </section>
    <footer class="business-footer"><span>輸出管理システム © 2026</span></footer>
  </div>
</template>
<style scoped>
.home-management {
  margin-top: 28px;
  padding-top: 24px;
  border-top: 1px solid var(--app-border);
}
.home-management > h2 {
  font-size: 0.9375rem;
  font-weight: 600;
  color: var(--app-brand);
  margin: 0 0 14px;
}
.management-cards {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}
.management-card {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 18px 20px;
  border: 1px solid var(--app-border);
  border-radius: 12px;
  background: var(--app-surface);
  color: var(--app-text);
  text-decoration: none;
  min-width: 0;
}
.management-card:hover {
  border-color: #b3c5e2;
  background: #fcfdff;
}
.management-card > div {
  min-width: 0;
}
.management-card h3 {
  font-size: 0.9375rem;
  font-weight: 600;
  margin: 0 0 5px;
}
.management-card p {
  font-size: 0.8125rem;
  line-height: 1.6;
  margin: 0;
  color: var(--app-secondary);
  overflow-wrap: anywhere;
}
.management-icon {
  width: 38px;
  height: 38px;
  display: grid;
  place-items: center;
  border-radius: 9px;
  background: var(--app-tint);
  color: var(--app-primary);
  flex-shrink: 0;
}
.management-icon svg {
  width: 21px;
  height: 21px;
}
.management-arrow {
  font-size: 24px;
  color: var(--app-secondary);
  margin-left: auto;
}
.management-card:focus-visible {
  outline: 2px solid var(--app-focus);
  outline-offset: 3px;
}
@media (max-width: 760px) {
  .management-cards {
    grid-template-columns: 1fr;
    gap: 12px;
  }
  .management-card {
    padding: 16px;
  }
  .home-management {
    margin-top: 24px;
    padding-top: 20px;
  }
}
</style>
<style scoped>
.business-home {
  max-width: 74rem;
  margin: 0 auto;
  min-height: calc(100dvh - 8.5rem);
  display: flex;
  flex-direction: column;
  color: var(--app-text);
}
.home-heading {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1.5rem;
  min-height: 13.5rem;
  padding: 2rem 2.375rem;
  margin-bottom: 2rem;
  overflow: hidden;
  border: 1px solid var(--app-border);
  border-radius: 1.125rem;
  background: linear-gradient(115deg, var(--app-surface), var(--app-tint));
}
.hero-copy {
  position: relative;
  z-index: 1;
  min-width: 0;
}
.home-heading h1 {
  margin: 0 0 0.75rem;
  font-size: var(--text-hero);
  font-weight: 700;
  letter-spacing: 0.025em;
  line-height: 1.45;
  overflow-wrap: anywhere;
}
.heading-mark {
  color: var(--app-primary);
  margin-left: 2px;
}
.hero-art {
  width: 19.375rem;
  height: auto;
  flex-shrink: 0;
  max-width: 35%;
  margin: -0.75rem -0.375rem -0.75rem 0;
}

.business-cards {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 1.375rem;
}
.business-card {
  --module-color: #3d6e96;
  --module-bg: #edf3f9;
  display: flex;
  flex-direction: column;
  position: relative;
  min-width: 0;
  text-decoration: none;
  color: inherit;
  background: var(--app-surface);
  padding: 1.5625rem 1.75rem 1.1875rem;
  border: 1px solid var(--app-border);
  border-radius: 0.9375rem;
  box-shadow: 0 3px 8px #203b5203;
  transition:
    transform 0.2s,
    border-color 0.2s,
    box-shadow 0.2s;
}
.module-02 {
  --module-color: #3e7279;
  --module-bg: #edf5f5;
}
.module-03 {
  --module-color: #526c84;
  --module-bg: #f0f3f7;
}
.module-04 {
  --module-color: #5f6c91;
  --module-bg: #f0f2f8;
}
.business-card:hover {
  transform: translateY(-3px);
  border-color: #9eb7cb;
  box-shadow: 0 10px 26px #203b520a;
}
.business-card:focus-visible {
  outline: 3px solid var(--app-focus);
  outline-offset: 4px;
}
.card-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 1.1875rem;
}
.business-icon {
  display: grid;
  place-items: center;
  width: 2.875rem;
  height: 2.875rem;
  border-radius: 0.8125rem;
  color: var(--module-color);
  background: var(--module-bg);
}
.business-icon svg {
  width: 1.5625rem;
  height: 1.5625rem;
}
.business-number {
  align-self: flex-start;
  margin-top: 2px;
  font-size: var(--text-xs);
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.1em;
  color: var(--app-muted);
}
.card-copy h2 {
  font-size: var(--text-card);
  line-height: 1.6;
  font-weight: 600;
  margin: 0 0 0.4375rem;
  letter-spacing: 0.01em;
  overflow-wrap: anywhere;
}
.card-copy p {
  font-size: var(--text-sm);
  line-height: 1.85;
  color: var(--app-secondary);
  margin: 0 0 1.25rem;
  overflow-wrap: anywhere;
}
.card-bottom {
  margin-top: auto;
  padding-top: 0.8125rem;
  border-top: 1px solid var(--app-divider);
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 0.75rem;
}
.business-open {
  display: flex;
  align-items: center;
  gap: 0.5625rem;
  flex-shrink: 0;
  margin-left: auto;
  font-size: var(--text-sm);
  font-weight: 500;
  color: var(--app-primary);
}
.business-arrow {
  display: grid;
  place-items: center;
  width: 1.875rem;
  height: 1.875rem;
  border: 1px solid var(--app-border);
  border-radius: 50%;
  background: var(--app-surface);
  transition:
    background 0.2s,
    color 0.2s,
    border-color 0.2s;
}
.business-arrow svg {
  width: 1.0625rem;
  height: 1.0625rem;
}
.business-card:hover .business-arrow {
  background: var(--app-primary);
  border-color: var(--app-primary);
  color: #fff;
}
.business-footer {
  display: flex;
  justify-content: space-between;
  gap: 1rem;
  flex-wrap: wrap;
  margin-top: auto;
  padding: 1.875rem 0 0.25rem;
  font-size: var(--text-xs);
  line-height: 1.8;
  color: var(--app-muted);
}
@media (min-width: 1500px) {
  .home-heading {
    min-height: 14.375rem;
    padding-left: 2.75rem;
  }
  .hero-art {
    width: 21.875rem;
  }
  .business-card {
    padding: 1.8125rem 2rem 1.375rem;
  }
  .card-top {
    margin-bottom: 1.375rem;
  }
  .card-copy p {
    margin-bottom: 1.5rem;
  }
}
@media (max-width: 1000px) {
  .home-heading {
    padding: 1.625rem;
    gap: 0.75rem;
  }
  .hero-art {
    width: 14.375rem;
    margin-right: -1.375rem;
  }
  .business-card {
    padding: 1.4375rem 1.375rem 1.0625rem;
  }
}
@media (max-width: 760px) {
  .business-cards {
    grid-template-columns: 1fr;
    gap: 1rem;
  }
  .home-heading {
    min-height: 11.25rem;
    margin-bottom: 1.6875rem;
    padding: 1.6875rem 1.5625rem;
  }
  .hero-art {
    position: absolute;
    right: -3.75rem;
    bottom: 0.375rem;
    width: 15rem;
    max-width: 70%;
    opacity: 0.18;
  }
  .hero-copy {
    max-width: 100%;
  }
  .business-card {
    padding: 1.375rem 1.5rem 1rem;
  }
  .card-top {
    margin-bottom: 0.875rem;
  }
  .card-copy p {
    margin-bottom: 1.0625rem;
  }
  .business-icon {
    width: 2.6875rem;
    height: 2.6875rem;
  }
  .business-footer {
    padding-top: 1.5625rem;
    gap: 0.25rem;
    flex-direction: column;
  }
}
@media (max-width: 380px) {
  .home-heading {
    padding: 1.5rem 1.25rem;
  }
  .business-card {
    padding: 1.3125rem 1.25rem 0.9375rem;
  }
  .hero-art {
    right: -5.625rem;
    opacity: 0.14;
  }
}
@media (prefers-reduced-motion: reduce) {
  .business-card,
  .business-arrow {
    transition: none;
  }
  .business-card:hover {
    transform: none;
  }
}
</style>

<style scoped>
.business-home {
  max-width: 76rem;
  min-height: calc(100dvh - 9rem);
}
.home-heading {
  min-height: 10.75rem;
  padding: 1.75rem 2rem;
  margin-bottom: 1.5rem;
  border-radius: 16px;
  background: linear-gradient(110deg, #fff, #f6f8fb);
  box-shadow: 0 2px 8px #16344c03;
}
.home-heading h1 {
  margin: 0;
  letter-spacing: 0.02em;
  font-weight: 650;
  font-size: clamp(1.6rem, 1.25rem + 0.9vw, 2rem);
}
.hero-art {
  width: 17rem;
  max-width: 32%;
  margin: -1.125rem 0;
}
.business-cards {
  gap: 1.25rem;
}
.business-card {
  min-height: 13.25rem;
  padding: 1.5rem 1.625rem 1.125rem;
  border-radius: 13px;
  box-shadow: 0 2px 6px #16344c04;
  transition:
    transform 0.18s ease,
    border-color 0.18s ease,
    box-shadow 0.18s ease;
}
.business-card:hover {
  transform: translateY(-2px);
  border-color: #b3c5e2;
  box-shadow: 0 8px 24px #16344c0b;
}
.card-top {
  margin-bottom: 1rem;
}
.business-icon {
  width: 2.75rem;
  height: 2.75rem;
  border-radius: 11px;
}
.business-number {
  font-size: 0.75rem;
  color: var(--app-muted);
}
.card-copy h2 {
  font-size: clamp(1.125rem, 1.03rem + 0.18vw, 1.3125rem);
  font-weight: 600;
  letter-spacing: 0.01em;
  margin-bottom: 0.375rem;
}
.card-copy p {
  font-size: var(--text-sm);
  line-height: 1.7;
  margin-bottom: 1rem;
  color: var(--app-secondary);
}
.card-bottom {
  padding-top: 0.625rem;
}
.business-open {
  font-size: 0.8125rem;
}
.business-arrow {
  width: 1.75rem;
  height: 1.75rem;
  background: var(--app-surface);
}
.module-01,
.module-02,
.module-03,
.module-04 {
  --module-color: var(--app-primary);
  --module-bg: #edf2fa;
}
.business-footer {
  padding-top: 1.5rem;
  font-size: 0.75rem;
}
@media (min-width: 1700px) {
  .home-heading {
    min-height: 12rem;
  }
  .business-card {
    padding: 1.75rem 1.875rem 1.25rem;
    min-height: 14rem;
  }
}
@media (max-width: 760px) {
  .home-heading {
    min-height: 8.75rem;
    padding: 1.5rem;
    margin-bottom: 1.125rem;
  }
  .hero-art {
    max-width: 65%;
    opacity: 0.2;
    right: -3rem;
    width: 15rem;
  }
  .business-cards {
    gap: 1rem;
  }
  .business-card {
    min-height: 12.5rem;
    padding: 1.25rem 1.375rem 1rem;
  }
}
@media (prefers-reduced-motion: reduce) {
  .business-card,
  .business-arrow {
    transition: none;
  }
  .business-card:hover {
    transform: none;
  }
}
</style>
