// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
// TODO: Add SDKs for Firebase products that you want to use
// import { initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";
import { getDatabase } from "firebase/database";
// https://firebase.google.com/docs/web/setup#available-libraries

// Your web app's Firebase configuration
const firebaseConfig = {
  apiKey: "AIzaSyA4QMeffTv3NIoXK82drRsXffAwuPbEhDk",
  authDomain: "factory-aa077.firebaseapp.com",
  databaseURL: "https://factory-aa077-default-rtdb.firebaseio.com",
  projectId: "factory-aa077",
  storageBucket: "factory-aa077.firebasestorage.app",
  messagingSenderId: "1045352893782",
  appId: "1:1045352893782:web:25ef4d4d4d761daa779af7"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
// const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getDatabase(app);