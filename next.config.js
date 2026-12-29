/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // We don't use Image optimization (admin tool, mocked images only)
  images: { unoptimized: true },
  // S485: まとめた画面の古いアドレスは、同じことができる画面へ送る
  async redirects() {
    return [
      { source: '/inventories', destination: '/devices', permanent: false },
      { source: '/products', destination: '/', permanent: false },
      { source: '/users', destination: '/settings', permanent: false },
      { source: '/live-control', destination: '/play', permanent: false },
      { source: '/gacha/account-default', destination: '/devices', permanent: false },
    ];
  },
};

module.exports = nextConfig;
