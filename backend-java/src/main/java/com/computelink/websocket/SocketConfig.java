package com.computelink.websocket;

import com.computelink.config.CorsSetup;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.socket.config.annotation.EnableWebSocket;
import org.springframework.web.socket.config.annotation.WebSocketConfigurer;
import org.springframework.web.socket.config.annotation.WebSocketHandlerRegistry;

@Configuration
@EnableWebSocket
public class SocketConfig implements WebSocketConfigurer {

    private final CoordinatorSocketHandler handler;

    public SocketConfig(CoordinatorSocketHandler handler) {
        this.handler = handler;
    }

    @Override
    public void registerWebSocketHandlers(WebSocketHandlerRegistry registry) {
        registry.addHandler(handler, "/ws/*").setAllowedOriginPatterns(CorsSetup.ORIGIN_PATTERNS);
    }
}
