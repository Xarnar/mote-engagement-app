import { TestBed } from '@angular/core/testing';
import {
  HTTP_INTERCEPTORS,
  HttpClient,
  provideHttpClient,
  withInterceptorsFromDi,
} from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TokenInterceptor } from './token.interceptor';
import { TokenService } from '../services/token.service';
import { environment } from 'src/environments/environment';

describe('TokenInterceptor', () => {
  let http: HttpClient;
  let httpMock: HttpTestingController;
  let tokenServiceSpy: jasmine.SpyObj<TokenService>;

  beforeEach(() => {
    tokenServiceSpy = jasmine.createSpyObj('TokenService', ['getToken']);

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
        { provide: TokenService, useValue: tokenServiceSpy },
        { provide: HTTP_INTERCEPTORS, useClass: TokenInterceptor, multi: true },
      ],
    });

    http = TestBed.inject(HttpClient);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('injects Authorization Bearer header for API requests when token is present', () => {
    tokenServiceSpy.getToken.and.returnValue('jwt-token-abc');

    http.get(`${environment.baseUrl}/room`).subscribe();

    const req = httpMock.expectOne(`${environment.baseUrl}/room`);
    expect(req.request.headers.get('Authorization')).toBe('Bearer jwt-token-abc');
    req.flush([]);
  });

  it('does not attach Authorization header to external origins or when token is absent', () => {
    tokenServiceSpy.getToken.and.returnValue('jwt-token-abc');

    http.get('https://external.example.com/public').subscribe();
    const externalReq = httpMock.expectOne('https://external.example.com/public');
    expect(externalReq.request.headers.has('Authorization')).toBeFalse();
    externalReq.flush({});

    tokenServiceSpy.getToken.and.returnValue(undefined);
    http.get(`${environment.baseUrl}/polls`).subscribe();
    const noTokenReq = httpMock.expectOne(`${environment.baseUrl}/polls`);
    expect(noTokenReq.request.headers.has('Authorization')).toBeFalse();
    noTokenReq.flush([]);
  });
});
