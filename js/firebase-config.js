
export const firebaseConfig = {
    apiKey: "AIzaSyCDPYFIoTFmW1WT6aUhJZCHmvtYlIreG7I",
    authDomain: "unlost7733.firebaseapp.com",
    projectId: "unlost7733",
    storageBucket: "unlost7733.firebasestorage.app",
    messagingSenderId: "550689956053",
    appId: "1:550689956053:web:fcdc3770539a01d2b1025c",
    measurementId: "G-EE9KYYF9WY"
};


export function isDemoMode() {
  const required = [firebaseConfig.apiKey, firebaseConfig.projectId, firebaseConfig.appId];
  return required.some((val) => !val || typeof val !== 'string' || val.startsWith('YOUR_'));
}
