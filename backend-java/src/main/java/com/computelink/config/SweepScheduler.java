package com.computelink.config;

import com.computelink.service.TaskService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
@ConditionalOnProperty(name = "computelink.sweep-enabled", havingValue = "true")
public class SweepScheduler {

    private static final Logger log = LoggerFactory.getLogger(SweepScheduler.class);

    private final TaskService tasks;

    public SweepScheduler(TaskService tasks) {
        this.tasks = tasks;
    }

    @Scheduled(fixedDelayString = "${computelink.sweep-ms:2000}")
    public void sweep() {
        try {
            tasks.sweep();
        } catch (RuntimeException exception) {
            log.warn("Heartbeat and lease sweep failed");
        }
    }
}
