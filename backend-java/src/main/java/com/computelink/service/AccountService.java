package com.computelink.service;

import com.computelink.domain.User;
import com.computelink.domain.UserToken;
import com.computelink.dto.AccountDtos.AuthView;
import com.computelink.dto.AccountDtos.LoginRequest;
import com.computelink.dto.AccountDtos.RegisterRequest;
import com.computelink.dto.AccountDtos.UserView;
import com.computelink.repository.UserRepository;
import com.computelink.repository.UserTokenRepository;
import java.time.LocalDateTime;
import java.util.regex.Pattern;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class AccountService {

    private static final Pattern EMAIL = Pattern.compile("^[a-z0-9._%+-]+@[a-z0-9.-]+\\.[a-z]{2,}$");

    private final UserRepository users;
    private final UserTokenRepository tokens;
    private final CoordinatorKit kit;
    private final BCryptPasswordEncoder passwords = new BCryptPasswordEncoder();

    public AccountService(UserRepository users, UserTokenRepository tokens, CoordinatorKit kit) {
        this.users = users;
        this.tokens = tokens;
        this.kit = kit;
    }

    @Transactional
    public AuthView register(RegisterRequest request) {
        String email = normalizeEmail(request.email());
        validatePassword(request.password());
        if (users.findByEmail(email).isPresent()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "an account with that email already exists");
        }
        User user = new User();
        user.setId(kit.newId());
        user.setEmail(email);
        user.setPasswordHash(passwords.encode(request.password()));
        user.setDisplayName(displayName(request.displayName(), email));
        user.setCreatedAt(kit.now());
        try {
            users.saveAndFlush(user);
        } catch (DataIntegrityViolationException exception) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "an account with that email already exists");
        }
        return issue(user);
    }

    @Transactional
    public AuthView login(LoginRequest request) {
        String email = request.email() == null ? "" : request.email().trim().toLowerCase();
        User user = users.findByEmail(email).orElse(null);
        if (user == null || request.password() == null || !passwords.matches(request.password(), user.getPasswordHash())) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "invalid email or password");
        }
        return issue(user);
    }

    @Transactional
    public void logout(String token) {
        UserToken stored = tokens.findByTokenHash(kit.sha256(token == null ? "" : token)).orElse(null);
        if (stored != null) {
            tokens.delete(stored);
        }
    }

    @Transactional(readOnly = true)
    public User requireUser(String token) {
        if (token == null || token.isBlank()) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "invalid user token");
        }
        UserToken stored = tokens.findByTokenHash(kit.sha256(token)).orElse(null);
        if (stored == null || !stored.getExpiresAt().isAfter(kit.now())) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "invalid user token");
        }
        return stored.getUser();
    }

    public UserView view(User user) {
        return new UserView(user.getId(), user.getEmail(), user.getDisplayName());
    }

    private AuthView issue(User user) {
        LocalDateTime now = kit.now();
        String raw = kit.newToken();
        UserToken token = new UserToken();
        token.setId(kit.newId());
        token.setUser(user);
        token.setTokenHash(kit.sha256(raw));
        token.setCreatedAt(now);
        token.setExpiresAt(now.plusDays(7));
        tokens.save(token);
        return new AuthView(view(user), raw, kit.iso(token.getExpiresAt()));
    }

    private static String normalizeEmail(String email) {
        String normalized = email == null ? "" : email.trim().toLowerCase();
        if (!EMAIL.matcher(normalized).matches()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "enter a valid email address");
        }
        return normalized;
    }

    private static void validatePassword(String password) {
        if (password == null || password.length() < 8 || password.length() > 72) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "use at least 8 characters with a letter and a digit");
        }
        boolean letter = password.chars().anyMatch(Character::isLetter);
        boolean digit = password.chars().anyMatch(Character::isDigit);
        if (!letter || !digit) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "use at least 8 characters with a letter and a digit");
        }
    }

    private static String displayName(String requested, String email) {
        String trimmed = requested == null ? "" : requested.trim();
        if (!trimmed.isEmpty()) {
            return trimmed.length() > 40 ? trimmed.substring(0, 40) : trimmed;
        }
        String local = email.substring(0, email.indexOf('@'));
        return local.length() > 40 ? local.substring(0, 40) : local;
    }
}
