// One switch for the whole tab: /demo turns it on so nothing it does can reach a real account.
let demo = false;

export const setDemoMode = (on) => {
  demo = !!on;
};

export const isDemoMode = () => demo;
