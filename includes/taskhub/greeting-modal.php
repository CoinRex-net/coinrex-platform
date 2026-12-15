<?php

// Static HTML partial.
?>
<!-- Greeting Modal (shown on check-in) -->
<div class="taskhub-greeting-modal" id="taskhubGreetingModal" hidden>
    <div class="taskhub-greeting-backdrop" data-greeting-close></div>
    <div class="taskhub-greeting-dialog">
        <div class="taskhub-greeting-orb"></div>
        <div class="taskhub-greeting-content">
            <span class="taskhub-greeting-emoji">🚀</span>
            <h2 id="greetingTitle">Welcome to LearnHub!</h2>
            <p id="greetingMessage">Start your 10-day MicroMission journey.</p>
            <div class="taskhub-greeting-day-badge" id="greetingDayBadge">
                <span class="taskhub-greeting-day-label">Day</span>
                <strong id="greetingDayNumber">1</strong>
            </div>
            <p class="taskhub-greeting-sub" id="greetingSub">Complete tasks, earn rewards, and unlock new levels!</p>
            
            <!-- Journey Overview -->
            <div class="th-greeting-overview">
                <div class="th-greeting-overview-item">
                    <span class="th-greeting-overview-icon">📅</span>
                    <div>
                        <strong>10 Days</strong>
                        <span>of guided training</span>
                    </div>
                </div>
                <div class="th-greeting-overview-item">
                    <span class="th-greeting-overview-icon">💰</span>
                    <div>
                        <strong>Earn $REX</strong>
                        <span>for each task completed</span>
                    </div>
                </div>
                <div class="th-greeting-overview-item">
                    <span class="th-greeting-overview-icon">🎁</span>
                    <div>
                        <strong>Mystery Box</strong>
                        <span>on Day 10 completion</span>
                    </div>
                </div>
                <div class="th-greeting-overview-item">
                    <span class="th-greeting-overview-icon">🏆</span>
                    <div>
                        <strong>Pro Access</strong>
                        <span>unlock after graduation</span>
                    </div>
                </div>
            </div>
            
            <p class="taskhub-greeting-tip">💡 <strong>Tip:</strong> Complete tasks in order. Each task unlocks the next one automatically!</p>
            
            <button type="button" class="primary-btn" id="greetingAction">Let's Go! 🚀</button>
        </div>
    </div>
</div>
