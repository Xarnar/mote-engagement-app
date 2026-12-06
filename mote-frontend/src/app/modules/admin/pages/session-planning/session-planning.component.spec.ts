import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideRouter, Router } from '@angular/router';
import { of } from 'rxjs';
import { SessionPlanningComponent } from './session-planning.component';
import { Mote2SessionService } from 'src/app/services/mote2-session.service';
import { RoomService } from 'src/app/services/room.service';
import { Course, CourseHistory } from 'src/app/interfaces/mote2.interface';

describe('SessionPlanningComponent', () => {
  let fixture: ComponentFixture<SessionPlanningComponent>;
  let component: SessionPlanningComponent;
  let mote2Spy: jasmine.SpyObj<Mote2SessionService>;
  let roomSpy: jasmine.SpyObj<RoomService>;
  let router: Router;

  const sampleCourse: Course = {
    _id: 'course-1',
    name: 'Estructuras de Datos',
    code: 'SIS-301',
    teacherId: 'teacher-1',
    modality: 'hybrid',
    active: true,
    createdAt: '2026-12-01T10:00:00Z',
  };

  const sampleHistory: CourseHistory = {
    courseId: 'course-1',
    courseName: 'Estructuras de Datos',
    courseCode: 'SIS-301',
    modality: 'hybrid',
    closedSessionsCount: 1,
    totals: {
      totalSegments: 3,
      totalQuickResponses: 20,
      incomprehensionCount: 4,
      negativeAffectCount: 2,
      incomprehensionRate: 0.2,
      negativeAffectRate: 0.1,
    },
    bayesianPrior: {
      comprehension: { alpha: 5, beta: 17, successes: 4, trials: 20, meanRate: 0.2273 },
      affective: { alpha: 3, beta: 19, successes: 2, trials: 20, meanRate: 0.1364 },
    },
    bySegmentType: {},
    sessions: [],
  };

  beforeEach(async () => {
    mote2Spy = jasmine.createSpyObj('Mote2SessionService', [
      'getCourses',
      'createCourse',
      'getCourseHistory',
      'createSessionPlan',
      'setActivePlan',
    ]);
    mote2Spy.getCourses.and.returnValue(of([sampleCourse]));
    mote2Spy.getCourseHistory.and.returnValue(of(sampleHistory));
    mote2Spy.createCourse.and.returnValue(
      of({
        _id: 'course-2',
        name: 'Bases de Datos',
        code: 'BDD-201',
        teacherId: 'teacher-1',
        modality: 'online',
        active: true,
        createdAt: '2026-12-06T10:00:00Z',
      })
    );
    mote2Spy.createSessionPlan.and.returnValue(
      of({
        room: {
          _id: 'room-new',
          name: 'Sesión 2 - Grafos',
          code: 'GR22',
          users: [],
          status: true,
          createdAt: new Date(),
          __v: 0,
        },
        sessionPlan: {
          _id: 'plan-new',
          roomId: 'room-new',
          courseId: 'course-1',
          teacherId: 'teacher-1',
          currentSegmentIndex: -1,
          createdAt: '2026-12-06T10:00:00Z',
          segments: [],
        },
      })
    );

    roomSpy = jasmine.createSpyObj('RoomService', [
      'getRoomCode',
      'setRoomId',
      'setRoomCode',
      'joinRoom',
    ]);
    roomSpy.getRoomCode.and.returnValue('');

    await TestBed.configureTestingModule({
      imports: [SessionPlanningComponent],
      providers: [
        provideNoopAnimations(),
        provideRouter([]),
        { provide: Mote2SessionService, useValue: mote2Spy },
        { provide: RoomService, useValue: roomSpy },
      ],
    }).compileComponents();

    router = TestBed.inject(Router);
    spyOn(router, 'navigate').and.resolveTo(true);

    fixture = TestBed.createComponent(SessionPlanningComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('loads teacher courses, selects the first course, and fetches history', () => {
    expect(mote2Spy.getCourses).toHaveBeenCalledWith(true);
    expect(component.planForm.get('courseId')?.value).toBe('course-1');
    expect(mote2Spy.getCourseHistory).toHaveBeenCalledWith('course-1');
    expect(component.courseHistory()?.closedSessionsCount).toBe(1);
  });

  it('creates a new course and auto-selects it', () => {
    component.openNewCourseDialog();
    component.newCourseForm.setValue({
      name: 'Bases de Datos',
      code: 'BDD-201',
      modality: 'online',
    });
    component.submitNewCourse();

    expect(mote2Spy.createCourse).toHaveBeenCalledWith({
      name: 'Bases de Datos',
      code: 'BDD-201',
      modality: 'online',
    });
    expect(component.planForm.get('courseId')?.value).toBe('course-2');
    expect(component.showNewCourseDialog()).toBeFalse();
  });

  it('reorders segments, submits sequential order in POST /session-plans, and redirects to roomInfo', () => {
    component.planForm.get('roomName')?.setValue('Sesión 2 - Grafos');
    component.addSegment();
    component.segmentsArray.at(1).patchValue({
      title: 'Práctica BFS',
      type: 'actividad',
      plannedDurationMin: 20,
      objective: 'Implementar cola',
      anticipatedDifficulty: true,
    });

    // Move segment 1 up to index 0
    component.moveSegmentUp(1);
    expect(component.totalPlannedMinutes).toBe(30);

    component.saveSessionPlan('roomInfo');

    expect(mote2Spy.createSessionPlan).toHaveBeenCalledWith({
      courseId: 'course-1',
      roomName: 'Sesión 2 - Grafos',
      segments: [
        {
          order: 0,
          title: 'Práctica BFS',
          type: 'actividad',
          plannedDurationMin: 20,
          objective: 'Implementar cola',
          anticipatedDifficulty: true,
        },
        {
          order: 1,
          title: 'Introducción y objetivos',
          type: 'exposicion',
          plannedDurationMin: 10,
          objective: '',
          anticipatedDifficulty: false,
        },
      ],
    });
    expect(roomSpy.setRoomId).toHaveBeenCalledWith('room-new');
    expect(roomSpy.setRoomCode).toHaveBeenCalledWith('GR22');
    expect(roomSpy.joinRoom).toHaveBeenCalledWith('GR22');
    expect(router.navigate).toHaveBeenCalledWith(['/admin/panel', 'roomInfo']);
  });
});
