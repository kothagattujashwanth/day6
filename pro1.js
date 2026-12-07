const choices = {
  rock: { emoji: "✊", beats: "scissors" },
  paper: { emoji: "✋", beats: "rock" },
  scissors: { emoji: "✌️", beats: "paper" },
};

const playerScoreElement = document.querySelector("#player-score");
const computerScoreElement = document.querySelector("#computer-score");
const playerPickElement = document.querySelector("#player-pick");
const computerPickElement = document.querySelector("#computer-pick");
const playerPickNameElement = document.querySelector("#player-pick-name");
const computerPickNameElement = document.querySelector("#computer-pick-name");
const resultElement = document.querySelector("#result");
const instructionsElement = document.querySelector("#instructions");
const cameraToggleButton = document.querySelector("#camera-toggle");
const cameraView = document.querySelector("#camera-view");
const cameraVideo = document.querySelector("#camera");
const cameraStatus = document.querySelector("#camera-status");

let playerScore = 0;
let computerScore = 0;
let cameraStream;
let handLandmarker;
let animationFrame;
let previousVideoTime = -1;
let candidateGesture;
let candidateFrames = 0;
let waitingForHandRelease = false;
let noHandSince;

function playRound(playerChoice) {
  const choiceNames = Object.keys(choices);
  const computerChoice = choiceNames[Math.floor(Math.random() * choiceNames.length)];

  playerPickElement.textContent = choices[playerChoice].emoji;
  computerPickElement.textContent = choices[computerChoice].emoji;
  playerPickNameElement.textContent = playerChoice;
  computerPickNameElement.textContent = computerChoice;
  resultElement.classList.remove("win", "lose", "draw");

  if (playerChoice === computerChoice) {
    resultElement.textContent = "It's a draw!";
    resultElement.classList.add("draw");
  } else if (choices[playerChoice].beats === computerChoice) {
    playerScore += 1;
    playerScoreElement.textContent = playerScore;
    resultElement.textContent = "You win this round!";
    resultElement.classList.add("win");
  } else {
    computerScore += 1;
    computerScoreElement.textContent = computerScore;
    resultElement.textContent = "Computer wins this round!";
    resultElement.classList.add("lose");
  }
}

function setCameraStatus(message, isError = false) {
  cameraStatus.textContent = message;
  cameraStatus.classList.toggle("error", isError);
}

function classifyGesture(landmarks) {
  const fingers = [
    { tip: 8, joint: 6 },
    { tip: 12, joint: 10 },
    { tip: 16, joint: 14 },
    { tip: 20, joint: 18 },
  ];
  const extended = fingers.map(({ tip, joint }) =>
    landmarks[tip].y < landmarks[joint].y - 0.02
  );

  if (extended.every((isExtended) => !isExtended)) return "rock";
  if (extended.every(Boolean)) return "paper";
  if (extended[0] && extended[1] && !extended[2] && !extended[3]) return "scissors";
  return null;
}

function handleHandResult(landmarks, now) {
  if (!landmarks) {
    candidateGesture = undefined;
    candidateFrames = 0;
    if (waitingForHandRelease) {
      noHandSince ??= now;
      if (now - noHandSince >= 600) {
        waitingForHandRelease = false;
        noHandSince = undefined;
        setCameraStatus("Hand cleared. Show your next move.");
      }
    } else {
      setCameraStatus("Show your hand in the camera.");
    }
    return;
  }

  noHandSince = undefined;
  if (waitingForHandRelease) {
    setCameraStatus("Round played! Move your hand out of view, then show your next move.");
    return;
  }

  const gesture = classifyGesture(landmarks);
  if (!gesture) {
    candidateGesture = undefined;
    candidateFrames = 0;
    setCameraStatus("Gesture unclear. Show rock, paper, or scissors with your palm facing the camera.");
    return;
  }

  if (gesture === candidateGesture) {
    candidateFrames += 1;
  } else {
    candidateGesture = gesture;
    candidateFrames = 1;
  }

  setCameraStatus(`Recognizing ${gesture}...`);
  if (candidateFrames >= 6) {
    playRound(gesture);
    waitingForHandRelease = true;
    candidateGesture = undefined;
    candidateFrames = 0;
  }
}

function detectHands() {
  if (!handLandmarker || cameraVideo.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
    animationFrame = requestAnimationFrame(detectHands);
    return;
  }

  if (cameraVideo.currentTime !== previousVideoTime) {
    previousVideoTime = cameraVideo.currentTime;
    const result = handLandmarker.detectForVideo(cameraVideo, performance.now());
    handleHandResult(result.landmarks?.[0], performance.now());
  }
  animationFrame = requestAnimationFrame(detectHands);
}

function stopCamera() {
  cancelAnimationFrame(animationFrame);
  cameraStream?.getTracks().forEach((track) => track.stop());
  cameraStream = undefined;
  cameraVideo.srcObject = null;
  cameraView.classList.remove("is-active");
  handLandmarker?.close();
  handLandmarker = undefined;
  waitingForHandRelease = false;
  candidateGesture = undefined;
  candidateFrames = 0;
  noHandSince = undefined;
  cameraToggleButton.textContent = "Start camera";
  cameraToggleButton.disabled = false;
  setCameraStatus("Camera is off. You can still use the buttons below.");
}

async function startCamera() {
  if (!navigator.mediaDevices?.getUserMedia) {
    setCameraStatus("Camera access is unavailable. Open this page using HTTPS or localhost.", true);
    return;
  }

  cameraToggleButton.disabled = true;
  setCameraStatus("Requesting camera access...");

  try {
    cameraStream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: "user" },
    });
    cameraVideo.srcObject = cameraStream;
    await cameraVideo.play();
    cameraView.classList.add("is-active");
    setCameraStatus("Loading hand recognition...");

    const { FilesetResolver, HandLandmarker } = await import(
      "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/+esm"
    );
    const vision = await FilesetResolver.forVisionTasks(
      "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm"
    );
    handLandmarker = await HandLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
      },
      runningMode: "VIDEO",
      numHands: 1,
      minHandDetectionConfidence: 0.6,
      minHandPresenceConfidence: 0.6,
      minTrackingConfidence: 0.6,
    });

    cameraToggleButton.textContent = "Stop camera";
    cameraToggleButton.disabled = false;
    instructionsElement.textContent = "Hold one gesture steady until the round plays";
    setCameraStatus("Camera ready. Show rock, paper, or scissors.");
    animationFrame = requestAnimationFrame(detectHands);
  } catch (error) {
    stopCamera();
    const message = error.name === "NotAllowedError"
      ? "Camera permission was denied. Allow access in your browser settings, then try again."
      : error.name === "NotFoundError"
        ? "No camera was found. Connect a camera or use the buttons below."
        : `Could not start camera hand recognition: ${error.message}`;
    setCameraStatus(message, true);
  }
}

document.querySelectorAll(".choice").forEach((button) => {
  button.addEventListener("click", () => playRound(button.dataset.choice));
});

cameraToggleButton.addEventListener("click", () => {
  if (cameraStream) {
    stopCamera();
    instructionsElement.textContent = "Choose a move with your hand or the buttons";
  } else {
    startCamera();
  }
});

document.querySelector("#reset").addEventListener("click", () => {
  playerScore = 0;
  computerScore = 0;
  playerScoreElement.textContent = "0";
  computerScoreElement.textContent = "0";
  playerPickElement.textContent = "❔";
  computerPickElement.textContent = "❔";
  playerPickNameElement.textContent = "Ready?";
  computerPickNameElement.textContent = "Waiting...";
  resultElement.textContent = "Make your move!";
  resultElement.classList.remove("win", "lose", "draw");
});

window.addEventListener("pagehide", stopCamera);
