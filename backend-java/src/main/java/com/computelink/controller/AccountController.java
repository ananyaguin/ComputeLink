package com.computelink.controller;

import com.computelink.dto.AccountDtos.AuthView;
import com.computelink.dto.AccountDtos.LoginRequest;
import com.computelink.dto.AccountDtos.RegisterRequest;
import com.computelink.dto.AccountDtos.UserView;
import com.computelink.dto.Wire;
import com.computelink.service.AccountService;
import com.computelink.service.SessionService;
import jakarta.validation.Valid;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/accounts")
public class AccountController {

    private final AccountService accounts;
    private final SessionService sessions;

    public AccountController(AccountService accounts, SessionService sessions) {
        this.accounts = accounts;
        this.sessions = sessions;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public AuthView register(@Valid @RequestBody RegisterRequest request) {
        return accounts.register(request);
    }

    @PostMapping("/login")
    public AuthView login(@Valid @RequestBody LoginRequest request) {
        return accounts.login(request);
    }

    @PostMapping("/logout")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void logout(@RequestHeader(value = "X-User-Token", required = false) String userToken) {
        accounts.logout(userToken);
    }

    @GetMapping("/me")
    public UserView me(@RequestHeader(value = "X-User-Token", required = false) String userToken) {
        return accounts.view(accounts.requireUser(userToken));
    }

    @GetMapping("/sessions")
    public List<Wire.MemberSessionView> sessions(@RequestHeader(value = "X-User-Token", required = false) String userToken) {
        return sessions.listForUser(userToken);
    }
}
