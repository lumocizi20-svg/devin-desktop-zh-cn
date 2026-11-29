export const version = '3.15.14';
export const commit = 'cfa79668e1a5e000e036cea74fc23449b0aedec3';

// 原版文件指纹用于区分已验证的发行构建和其他本地改动。
export const files = {
  chat: {
    path: 'out/vs/workbench/windsurf-chat-client/index.js',
    sha256: '3c45ddf4eb2cef9a440da59b47babc7e876d4fbc908799286f21d3d95c027f00',
  },
  sessions: {
    path: 'out/vs/sessions/sessions.desktop.main.js',
    sha256: '5e5e2bf46c379d0823678ddacf4ab41188166ae25a482dcb80bff1c7ac7ad0fe',
  },
  host: {
    path: 'out/vs/workbench/devin-webapp-host/assets/chunk-entry-host-editor-mode-menu-YBFbD6R1.js',
    sha256: 'e767a54369478aa91ab5ffdcc4af84f2a70e108d8e9eefc40f0057fb342abab4',
  },
  editor: {
    path: 'out/vs/workbench/workbench.desktop.main.js',
    sha256: '39fd1303e42d735c59f252c94210a173344c1db497974874631a6fc6007a9080',
  },
  status: {
    path: 'extensions/windsurf/dist/extension.js',
    sha256: '4d0d46147ad1ceaa720f431dfc4ca6c70b4054e7a2a0a616466dae2894f2ad2a',
  },
  product: {
    path: 'product.json',
    sha256: 'f268a235055493fc4ec3fe99eea3a6489c28eb6a63cb9328b884ac7f010b774c',
  },
};

export const upstreamDictionarySha256 = 'e8f83555134761be0938a17b64d8315838a722dcdcac9e32476ffc81e417803c';
