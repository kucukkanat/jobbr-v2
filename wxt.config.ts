import { defineConfig } from 'wxt';
import preact from '@preact/preset-vite';

// WXT config — privacy-first MV3 extension.
// Permissions follow PRD §5: three-tier model, NO <all_urls>.
export default defineConfig({
  srcDir: 'src',
  vite: () => ({
    plugins: [preact()],
    define: {
      __APP_VERSION__: JSON.stringify(process.env.npm_package_version ?? '0.0.0'),
    },
  }),
  manifest: {
    name: 'Job-Seeker Copilot',
    short_name: 'Copilot',
    description:
      'Privacy-first job-search copilot. Track applications, tailor résumés, prep interviews, autofill forms. Your keys, your data, on your machine.',
    permissions: ['storage', 'alarms', 'notifications', 'offscreen', 'sidePanel', 'activeTab', 'scripting'],
    optional_host_permissions: ['https://*/*'],
    host_permissions: ['https://openrouter.ai/*', 'https://api.deepseek.com/*'],
    icons: {
      16: 'icon/16.png',
      32: 'icon/32.png',
      48: 'icon/48.png',
      96: 'icon/96.png',
      128: 'icon/128.png',
    },
    action: {
      default_title: 'Job-Seeker Copilot',
    },
    side_panel: {
      default_path: 'sidepanel.html',
    },
  },
});
