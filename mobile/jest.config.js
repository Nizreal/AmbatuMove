module.exports = {
  resolver: "react-native-reanimated/jest/resolver",
  preset: "jest-expo",
  testMatch: ["**/*.test.ts", "**/*.test.tsx"],
  setupFiles: ["./jest.setup.js"],
  testTimeout: 20000,
};
