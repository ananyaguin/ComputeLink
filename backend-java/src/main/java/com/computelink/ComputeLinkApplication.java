package com.computelink;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@EnableScheduling
public class ComputeLinkApplication {

    public static void main(String[] args) {
        SpringApplication.run(ComputeLinkApplication.class, args);
    }
}
