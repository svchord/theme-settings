export default {
  extends: ['@commitlint/config-conventional'],
  rules: {
    // 标题上限放宽到 100：中文标题信息密度高，默认的 72 字符经常写不完。
    'header-max-length': [2, 'always', 100],
    'body-max-line-length': [0],
    'subject-case': [0],
  },
  ignores: [
    (message) => /^Merge (pull request|branch|remote-tracking)/.test(message),
    (message) => /^chore\(release\): /.test(message),
    (message) => /^Revert "/.test(message),
  ],
};
